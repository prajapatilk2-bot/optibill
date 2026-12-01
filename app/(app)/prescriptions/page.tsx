"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import { useDebounce } from "@/hooks/useDebounce";
import { eyeSummary, formatDate } from "@/lib/format";
import type { Prescription } from "@/lib/types";
import ExportCsvButton from "@/components/ExportCsvButton";
import { restoreIds, withoutIds } from "@/lib/optimistic";
import { PRESCRIPTION_COLUMNS, downloadCsv, prescriptionRows } from "@/lib/csvExport";
import { ConfirmDialog, EmptyState, PageHeader, SearchInput, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/SessionContext";
import { canEditRecords, canSeeFinance } from "@/lib/roles";

export default function PrescriptionsPage() {
  const toast = useToast();
  const role = useUser().role;
  const showBranch = canSeeFinance(role);
  const canDelete = canEditRecords(role); // Manager and above
  const [list, setList] = useState<Prescription[] | null>(null);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300); // the list follows the box 300 ms after typing stops
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [confirm, setConfirm] = useState<{ ids: number[]; bulk: boolean } | null>(null); // what the open confirm dialog will delete

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await api<Prescription[]>(`/api/prescriptions${qs({ search: debouncedSearch })}`);
        if (!cancelled) {
          setList(data);
          // only rows that are still on screen can stay selected (a search or a delete may have removed some)
          setSelected((prev) => {
            const visible = new Set(data.map((p) => p.id));
            const next = new Set(Array.from(prev).filter((id) => visible.has(id)));
            return next.size === prev.size ? prev : next;
          });
        }
      } catch (e) {
        if (!cancelled) {
          toast.error((e as Error).message);
          setList([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, reload, toast]);

  const allSelected = !!list && list.length > 0 && list.every((p) => selected.has(p.id));
  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(allSelected || !list ? new Set() : new Set(list.map((p) => p.id)));

  // Optimistic: the rows leave the list at once; if the server refuses, they come back with an error message.
  function runDelete() {
    if (!confirm) return;
    const { ids, bulk } = confirm;
    const before = list ?? [];
    setList((l) => (l ? withoutIds(l, ids) : l));
    setSelected((prev) => new Set(Array.from(prev).filter((id) => !ids.includes(id))));
    setConfirm(null);
    toast.success(bulk ? `${ids.length} prescription(s) deleted` : "Prescription deleted");
    const call = bulk ? api("/api/prescriptions/bulk-delete", { method: "POST", json: { ids: ids.map(String) } }) : api(`/api/prescriptions/${ids[0]}`, { method: "DELETE" });
    call.catch((e) => {
      setList((l) => (l ? restoreIds(l, before, ids) : before));
      toast.error(`Not deleted: ${(e as Error).message}`);
    });
  }

  const newBtn = <Link href="/prescriptions/new" className="btn-primary">+ New Prescription</Link>;

  return (
    <>
      <PageHeader title="Prescriptions">
        <ExportCsvButton disabled={!list || list.length === 0} onExport={() => downloadCsv("prescriptions", prescriptionRows(list ?? []), [...PRESCRIPTION_COLUMNS])} />
        {newBtn}
      </PageHeader>
      <div className="mb-4">
        <SearchInput value={search} onChange={setSearch} placeholder="Search by customer name or mobile" />
      </div>

      {canDelete && list && list.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-gray-700">
            <input type="checkbox" className="h-4 w-4 rounded border-gray-300 accent-indigo-600" checked={allSelected} onChange={toggleAll} aria-label="Select all prescriptions" />
            Select All
          </label>
          {selected.size > 0 && (
            <button type="button" className="btn-danger min-h-0 h-9 px-3 text-sm" onClick={() => setConfirm({ ids: Array.from(selected), bulk: true })}>
              Delete Selected ({selected.size})
            </button>
          )}
        </div>
      )}

      {list === null ? (
        <Spinner />
      ) : list.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="👁️"
            title={search ? "No prescriptions found" : "No prescriptions yet"}
            hint={search ? undefined : "Save an eye test result to see it here."}
            action={!search && newBtn}
          />
        </div>
      ) : (
        <>
          <ul className="space-y-2 md:hidden">
            {list.map((p) => (
              <li key={p.id} className="card p-4">
                <div className="flex items-start justify-between gap-2">
                  {canDelete && <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 rounded border-gray-300 accent-indigo-600" checked={selected.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Select prescription of ${p.name}`} />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{p.name}</p>
                    <p className="text-xs text-gray-500">{p.mobile || "—"} · {formatDate(p.date)}{showBranch ? ` · ${p.subStore?.name ?? "Main"}` : ""}</p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Link href={`/prescriptions/${p.id}`} className="btn-secondary">View</Link>
                    <Link href={`/prescriptions/${p.id}/edit`} className="btn-secondary">Edit</Link>
                    {canDelete && <button type="button" className="btn-secondary border-red-300 text-red-600 hover:bg-red-50" onClick={() => setConfirm({ ids: [p.id], bulk: false })} aria-label={`Delete prescription of ${p.name}`}>🗑️</button>}
                  </div>
                </div>
                <p className="mt-2 text-xs text-gray-700"><b>OD</b> {eyeSummary(p.odSph, p.odCyl, p.odAxis)}</p>
                <p className="text-xs text-gray-700"><b>OS</b> {eyeSummary(p.osSph, p.osCyl, p.osAxis)}</p>
              </li>
            ))}
          </ul>

          <div className="card hidden overflow-hidden md:block">
            <table className="w-full">
              <thead className="border-b border-gray-200 bg-gray-50">
                <tr>
                  {canDelete && (
                    <th className="th w-10">
                      <input type="checkbox" className="h-4 w-4 rounded border-gray-300 accent-indigo-600" checked={allSelected} onChange={toggleAll} aria-label="Select all prescriptions" />
                    </th>
                  )}
                  <th className="th">Date</th>
                  <th className="th">Name</th>
                  <th className="th">Mobile</th>
                  {showBranch && <th className="th">Branch</th>}
                  <th className="th">OD</th>
                  <th className="th">OS</th>
                  <th className="th" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {list.map((p) => (
                  <tr key={p.id} className={selected.has(p.id) ? "bg-indigo-50/50" : "hover:bg-gray-50"}>
                    {canDelete && (
                      <td className="td w-10">
                        <input type="checkbox" className="h-4 w-4 rounded border-gray-300 accent-indigo-600" checked={selected.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Select prescription of ${p.name}`} />
                      </td>
                    )}
                    <td className="td whitespace-nowrap">{formatDate(p.date)}</td>
                    <td className="td font-medium text-gray-900">{p.name}</td>
                    <td className="td">{p.mobile || "—"}</td>
                    {showBranch && <td className="td">{p.subStore?.name ?? <span className="text-gray-400">Main</span>}</td>}
                    <td className="td text-xs">{eyeSummary(p.odSph, p.odCyl, p.odAxis)}</td>
                    <td className="td text-xs">{eyeSummary(p.osSph, p.osCyl, p.osAxis)}</td>
                    <td className="td whitespace-nowrap text-right">
                      <Link href={`/prescriptions/${p.id}`} className="font-medium text-indigo-600 hover:underline">View</Link>
                      <Link href={`/prescriptions/${p.id}/edit`} className="ml-4 font-medium text-indigo-600 hover:underline">Edit</Link>
                      {canDelete && <button type="button" className="ml-4 font-medium text-red-600 hover:underline" onClick={() => setConfirm({ ids: [p.id], bulk: false })} aria-label={`Delete prescription of ${p.name}`}>Delete</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm.bulk ? "Delete prescriptions?" : "Delete prescription?"}
          message={confirm.bulk ? `Delete ${confirm.ids.length} prescription(s)? This cannot be undone.` : "Delete this prescription? This cannot be undone."}
          onConfirm={runDelete}
          onCancel={() => setConfirm(null)}
        />
      )}
    </>
  );
}
