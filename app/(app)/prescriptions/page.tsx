"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import { eyeSummary, formatDate } from "@/lib/format";
import type { Prescription } from "@/lib/types";
import { EmptyState, PageHeader, SearchInput, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/SessionContext";
import { canSeeFinance } from "@/lib/roles";

export default function PrescriptionsPage() {
  const toast = useToast();
  const showBranch = canSeeFinance(useUser().role);
  const [list, setList] = useState<Prescription[] | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const data = await api<Prescription[]>(`/api/prescriptions${qs({ search })}`);
        if (!cancelled) setList(data);
      } catch (e) {
        if (!cancelled) {
          toast.error((e as Error).message);
          setList([]);
        }
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [search, toast]);

  const newBtn = <Link href="/prescriptions/new" className="btn-primary">+ New Prescription</Link>;

  return (
    <>
      <PageHeader title="Prescriptions">{newBtn}</PageHeader>
      <div className="mb-4">
        <SearchInput value={search} onChange={setSearch} placeholder="Search by customer name or mobile" />
      </div>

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
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{p.name}</p>
                    <p className="text-xs text-gray-500">{p.mobile || "—"} · {formatDate(p.date)}{showBranch ? ` · ${p.subStore?.name ?? "Main"}` : ""}</p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Link href={`/prescriptions/${p.id}`} className="btn-secondary">View</Link>
                    <Link href={`/prescriptions/${p.id}/edit`} className="btn-secondary">Edit</Link>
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
                  <tr key={p.id} className="hover:bg-gray-50">
                    <td className="td whitespace-nowrap">{formatDate(p.date)}</td>
                    <td className="td font-medium text-gray-900">{p.name}</td>
                    <td className="td">{p.mobile || "—"}</td>
                    {showBranch && <td className="td">{p.subStore?.name ?? <span className="text-gray-400">Main</span>}</td>}
                    <td className="td text-xs">{eyeSummary(p.odSph, p.odCyl, p.odAxis)}</td>
                    <td className="td text-xs">{eyeSummary(p.osSph, p.osCyl, p.osAxis)}</td>
                    <td className="td whitespace-nowrap text-right">
                      <Link href={`/prescriptions/${p.id}`} className="font-medium text-indigo-600 hover:underline">View</Link>
                      <Link href={`/prescriptions/${p.id}/edit`} className="ml-4 font-medium text-indigo-600 hover:underline">Edit</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
