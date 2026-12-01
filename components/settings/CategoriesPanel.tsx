"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Category } from "@/lib/types";
import { ConfirmDialog, EmptyState, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";

type Sub = { id: number; name: string; categoryId: number; itemCount: number; hasStock: boolean };

/** Settings → Categories: every category with its sub-categories, a delete button on each and an inline "+ Add Subcategory". */
export default function CategoriesPanel() {
  const toast = useToast();
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [subs, setSubs] = useState<Sub[]>([]);
  const [names, setNames] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<Sub | null>(null);

  const load = useCallback(async () => {
    try {
      const [c, s] = await Promise.all([api<Category[]>("/api/categories"), api<Sub[]>("/api/subcategories")]);
      setCategories(c);
      setSubs(s);
    } catch (e) {
      toast.error((e as Error).message);
      setCategories([]);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  /** The row's "+ Add Subcategory" button: jump to that category's name box */
  function focusInput(id: number) {
    const el = document.getElementById(`sub-name-${id}`) as HTMLInputElement | null;
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
    el?.focus();
  }

  async function add(c: Category) {
    const name = (names[c.id] ?? "").trim();
    if (!name) return toast.error("Enter a subcategory name");
    setBusy(true);
    try {
      await api("/api/subcategories", { method: "POST", json: { categoryId: c.id, name } });
      setNames((n) => ({ ...n, [c.id]: "" }));
      toast.success(`Added ${name}`);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/api/subcategories/${deleting.id}`, { method: "DELETE" });
      toast.success("Subcategory deleted");
      setDeleting(null);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (categories === null) return <Spinner />;

  return (
    <div className="space-y-3">
      <div className="card p-4 sm:p-5">
        <h2 className="font-semibold text-gray-900">Categories &amp; Subcategories</h2>
        <p className="text-xs text-gray-500">
          Subcategories (e.g. Rimless, Half Rim) are optional and show in the item form after you pick the category. They stay internal and never print on the customer&apos;s bill.
          To add, rename or delete a category itself, use the <Link href="/categories" className="font-medium text-indigo-600 hover:underline">Categories page</Link>.
        </p>
      </div>

      {categories.length === 0 ? (
        <div className="card">
          <EmptyState icon="🏷️" title="No categories yet" action={<Link href="/categories" className="btn-primary">Add a category</Link>} />
        </div>
      ) : (
        categories.map((c) => {
          const mine = subs.filter((s) => s.categoryId === c.id);
          return (
            <section key={c.id} className="card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-medium text-gray-900">{c.name}</h3>
                <button type="button" className="btn-secondary min-h-0 h-9 px-3 text-sm" onClick={() => focusInput(c.id)}>
                  + Add Subcategory
                </button>
              </div>
              {mine.length === 0 ? (
                <p className="mt-1 text-sm text-gray-500">No subcategories yet.</p>
              ) : (
                <ul className="mt-2 divide-y divide-gray-100 rounded-lg border border-gray-200">
                  {mine.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-2 px-3 py-1">
                      <span className="truncate text-sm text-gray-800">{s.name}</span>
                      <button className="btn-icon h-10 w-10 shrink-0" aria-label={`Delete ${s.name}`} onClick={() => setDeleting(s)}>
                        🗑️
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <form
                className="mt-3 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  add(c);
                }}
              >
                <input
                  id={`sub-name-${c.id}`}
                  className="input-sm"
                  placeholder={`New subcategory name under ${c.name}`}
                  aria-label={`New subcategory name for ${c.name}`}
                  value={names[c.id] ?? ""}
                  maxLength={60}
                  onChange={(e) => setNames((n) => ({ ...n, [c.id]: e.target.value }))}
                />
                <button type="submit" className="btn-primary min-h-0 h-10 shrink-0 px-4 text-sm" disabled={busy}>
                  + Add Subcategory
                </button>
              </form>
            </section>
          );
        })
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete subcategory?"
          message={
            `"${deleting.name}" will be deleted.` +
            (deleting.itemCount > 0 ? ` ${deleting.itemCount} past bill item${deleting.itemCount === 1 ? "" : "s"} used it — they keep the name on their bills.` : "") +
            (deleting.hasStock ? " Its stock entry is removed too." : "")
          }
          busy={busy}
          onConfirm={remove}
          onCancel={() => setDeleting(null)}
        />
      )}
    </div>
  );
}
