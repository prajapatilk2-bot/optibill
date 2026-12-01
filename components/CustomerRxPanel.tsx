"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { eyeLine } from "@/lib/rx";
import type { Prescription } from "@/lib/types";

/**
 * On the bill form, once a saved customer is chosen: their last 3 prescriptions, each with "Use This Prescription"
 * (it is linked to the bill when the bill is saved) and a read-only view next to the list. "New Prescription" opens the
 * prescription form in a new tab so the bill you are typing is not lost; the list refreshes when you come back.
 */
export default function CustomerRxPanel({ customerId, picked, onPick }: { customerId: number; picked: Prescription | null; onPick: (p: Prescription | null) => void }) {
  const [list, setList] = useState<Prescription[] | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    api<Prescription[]>(`/api/prescriptions${qs({ customerId: String(customerId), limit: "3" })}`).then(setList).catch(() => setList([]));
  }, [customerId]);

  useEffect(() => {
    setList(null);
    load();
  }, [load]);
  useEffect(() => {
    window.addEventListener("focus", load); // back from the "New Prescription" tab
    return () => window.removeEventListener("focus", load);
  }, [load]);

  const [viewing, setViewing] = useState<Prescription | null>(null);
  const shown = viewing ?? picked;

  return (
    <section className="card mb-3 p-3" aria-label="Customer prescriptions">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="flex min-h-[36px] items-center gap-2 text-left text-sm font-bold text-gray-800" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          📋 Customer Prescriptions
          {list && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-600">{list.length}</span>}
          {picked && <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800">using {formatDate(picked.date)}</span>}
          <span className="text-xs font-normal text-gray-500">{open ? "▲ Hide" : "▼ Show"}</span>
        </button>
        <Link href={`/prescriptions/new?customerId=${customerId}`} target="_blank" rel="noopener" className="btn-secondary min-h-[36px] px-3 text-sm">+ New Prescription</Link>
      </div>

      {open && (
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div>
            {list === null ? (
              <p className="text-sm text-gray-500">Loading…</p>
            ) : list.length === 0 ? (
              <p className="text-sm text-gray-500">No prescriptions saved for this customer yet.</p>
            ) : (
              <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                {list.map((p) => (
                  <li key={p.id} className={`p-2.5 ${picked?.id === p.id ? "bg-green-50" : ""}`}>
                    <div className="flex items-center justify-between gap-2">
                      <button type="button" className="text-left text-sm font-medium text-indigo-700 hover:underline" onClick={() => setViewing(viewing?.id === p.id ? null : p)}>{formatDate(p.date)}</button>
                      {picked?.id === p.id ? (
                        <button type="button" className="text-xs font-semibold text-red-600 hover:underline" onClick={() => onPick(null)}>Don&apos;t use</button>
                      ) : (
                        <button type="button" className="btn-secondary min-h-0 h-8 px-3 text-xs" onClick={() => { onPick(p); setViewing(null); }}>Use This Prescription</button>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-gray-600"><b>OD</b> {eyeLine(p.odSph, p.odCyl, p.odAxis, p.odAdd ?? p.add)}</p>
                    <p className="text-xs text-gray-600"><b>OS</b> {eyeLine(p.osSph, p.osCyl, p.osAxis, p.osAdd ?? p.add)}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* read-only view beside the list */}
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm" aria-label="Prescription preview">
            {shown ? (
              <>
                <p className="mb-2 font-semibold text-gray-800">Prescription of {formatDate(shown.date)}{shown.doctorName ? ` · ${shown.doctorName}` : ""}</p>
                <table className="w-full text-center text-xs">
                  <thead><tr className="text-gray-500"><th /><th>SPH</th><th>CYL</th><th>AXIS</th><th>ADD</th><th>VISION</th></tr></thead>
                  <tbody>
                    {([["OD", shown.odSph, shown.odCyl, shown.odAxis, shown.odAdd ?? shown.add, shown.odVision], ["OS", shown.osSph, shown.osCyl, shown.osAxis, shown.osAdd ?? shown.add, shown.osVision]] as const).map(([eye, ...vals]) => (
                      <tr key={eye}><th className="py-1 text-left">{eye}</th>{vals.map((v, i) => <td key={i} className="py-1 tabular-nums">{v || "—"}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-2 text-xs text-gray-600">PD: {shown.pdFar ?? shown.pd ?? "—"}{shown.pdNear ? ` / ${shown.pdNear}` : ""} mm · {[shown.lensType, shown.lensCoating].filter(Boolean).join(" - ") || "no lens recommendation"}</p>
                <Link href={`/prescriptions/${shown.id}`} target="_blank" rel="noopener" className="mt-1 inline-block text-xs font-medium text-indigo-600 hover:underline">Open full prescription ↗</Link>
              </>
            ) : (
              <p className="text-gray-500">Pick a date on the left to see the full prescription here.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
