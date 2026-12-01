"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import { useDebounce } from "@/hooks/useDebounce";
import type { SupplierRow } from "@/lib/purchaseTypes";
import { ConfirmDialog, EmptyState, PageHeader, SearchInput, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";

export default function SuppliersPage() {
  const toast = useToast();
  const [suppliers, setSuppliers] = useState<SupplierRow[] | null>(null);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300); // the list follows the box 300 ms after typing stops
  const [toggling, setToggling] = useState<SupplierRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const d = await api<SupplierRow[]>(`/api/suppliers${qs({ search: debouncedSearch })}`);
        if (!cancelled) setSuppliers(d);
      } catch (e) {
        if (!cancelled) {
          toast.error((e as Error).message);
          setSuppliers([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, reload, toast]);

  const toggle = useCallback(async () => {
    if (!toggling) return;
    setBusy(true);
    try {
      await api(`/api/suppliers/${toggling.id}`, { method: "PUT", json: { isActive: !toggling.isActive } });
      toast.success(toggling.isActive ? `${toggling.name} deactivated` : `${toggling.name} activated`);
      setToggling(null);
      setReload((n) => n + 1);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [toggling, toast]);

  const actions = (s: SupplierRow) => (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-sm font-medium">
      <Link href={`/suppliers/${s.id}/edit`} className="text-indigo-600 hover:underline">Edit</Link>
      <Link href={`/suppliers/${s.id}`} className="text-indigo-600 hover:underline">View Purchases</Link>
      <button className={s.isActive ? "text-red-600 hover:underline" : "text-green-700 hover:underline"} onClick={() => setToggling(s)}>
        {s.isActive ? "Deactivate" : "Activate"}
      </button>
    </div>
  );
  const badge = (s: SupplierRow) => (
    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${s.isActive ? "bg-green-100 text-green-800" : "bg-gray-200 text-gray-600"}`}>{s.isActive ? "Active" : "Inactive"}</span>
  );

  return (
    <>
      <PageHeader title="Suppliers">
        <Link href="/suppliers/new" className="btn-primary">+ Add Supplier</Link>
      </PageHeader>
      <div className="mb-4"><SearchInput value={search} onChange={setSearch} placeholder="Search by name, phone, GSTIN or city" /></div>

      {suppliers === null ? (
        <Spinner />
      ) : suppliers.length === 0 ? (
        <div className="card">
          <EmptyState icon="🚚" title={search ? "No suppliers found" : "No suppliers yet"} hint={search ? "Try a different name, phone or GSTIN." : "Add the people you buy frames, lenses and accessories from."} action={!search && <Link href="/suppliers/new" className="btn-primary">+ Add Supplier</Link>} />
        </div>
      ) : (
        <>
          <ul className="space-y-2 md:hidden">
            {suppliers.map((s) => (
              <li key={s.id} className={`card p-4 ${s.isActive ? "" : "opacity-70"}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link href={`/suppliers/${s.id}`} className="block truncate font-semibold text-indigo-700">{s.name}</Link>
                    <p className="text-sm text-gray-600">{s.phone || "—"}{s.city ? ` · ${s.city}` : ""}</p>
                    {s.gstin && <p className="text-xs text-gray-500">GSTIN {s.gstin}</p>}
                    <p className="text-xs text-gray-500">{s.purchaseCount ?? 0} purchase{s.purchaseCount === 1 ? "" : "s"}</p>
                  </div>
                  {badge(s)}
                </div>
                <div className="mt-3">{actions(s)}</div>
              </li>
            ))}
          </ul>
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full">
              <thead className="border-b border-gray-200 bg-gray-50">
                <tr>
                  <th className="th">Name</th><th className="th">GSTIN</th><th className="th">Phone</th><th className="th">City</th>
                  <th className="th text-right">Purchases</th><th className="th">Active</th><th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {suppliers.map((s) => (
                  <tr key={s.id} className={`hover:bg-gray-50 ${s.isActive ? "" : "text-gray-500"}`}>
                    <td className="td font-medium"><Link href={`/suppliers/${s.id}`} className="text-indigo-700 hover:underline">{s.name}</Link></td>
                    <td className="td font-mono text-xs">{s.gstin || <span className="text-gray-400">—</span>}</td>
                    <td className="td">{s.phone || <span className="text-gray-400">—</span>}</td>
                    <td className="td">{s.city || <span className="text-gray-400">—</span>}</td>
                    <td className="td text-right tabular-nums">{s.purchaseCount ?? 0}</td>
                    <td className="td">{badge(s)}</td>
                    <td className="td">{actions(s)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {toggling && (
        <ConfirmDialog
          title={toggling.isActive ? "Deactivate supplier?" : "Activate supplier?"}
          message={toggling.isActive ? `${toggling.name} won't appear in the supplier list for new purchases. Past purchases stay.` : `${toggling.name} will be available for new purchases again.`}
          confirmLabel={toggling.isActive ? "Deactivate" : "Activate"}
          busy={busy}
          onConfirm={toggle}
          onCancel={() => setToggling(null)}
        />
      )}
    </>
  );
}
