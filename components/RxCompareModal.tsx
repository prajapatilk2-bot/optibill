"use client";

import { formatDate } from "@/lib/format";
import { comparePowers, describeChange } from "@/lib/rx";
import type { Prescription } from "@/lib/types";
import { Modal } from "@/components/ui";

const add = (p: Prescription, eye: "od" | "os") => (eye === "od" ? p.odAdd ?? p.add : p.osAdd ?? p.add);
const powers = (p: Prescription) => ({ ...p, odAdd: add(p, "od"), osAdd: add(p, "os"), pdFar: p.pdFar ?? p.pd });

/** Latest vs previous prescription side by side, with every changed value highlighted and described. */
export default function RxCompareModal({ latest, previous, onClose }: { latest: Prescription; previous: Prescription; onClose: () => void }) {
  const a = powers(previous);
  const b = powers(latest);
  const changes = comparePowers(a, b);
  const changed = new Set(changes.map((c) => `${c.eye}:${c.field}`));

  const rows: { eye: "OD" | "OS" | "PD"; label: string; field: string; prev: string | null; now: string | null }[] = [
    { eye: "OD", label: "OD (R) SPH", field: "SPH", prev: a.odSph, now: b.odSph },
    { eye: "OD", label: "OD (R) CYL", field: "CYL", prev: a.odCyl, now: b.odCyl },
    { eye: "OD", label: "OD (R) AXIS", field: "AXIS", prev: a.odAxis, now: b.odAxis },
    { eye: "OD", label: "OD (R) ADD", field: "ADD", prev: a.odAdd ?? null, now: b.odAdd ?? null },
    { eye: "OS", label: "OS (L) SPH", field: "SPH", prev: a.osSph, now: b.osSph },
    { eye: "OS", label: "OS (L) CYL", field: "CYL", prev: a.osCyl, now: b.osCyl },
    { eye: "OS", label: "OS (L) AXIS", field: "AXIS", prev: a.osAxis, now: b.osAxis },
    { eye: "OS", label: "OS (L) ADD", field: "ADD", prev: a.osAdd ?? null, now: b.osAdd ?? null },
    { eye: "PD", label: "Far PD (mm)", field: "Far PD", prev: a.pdFar ?? null, now: b.pdFar ?? null },
  ];

  return (
    <Modal title="Compare Power Change" onClose={onClose}>
      <div className="space-y-4">
        <div className="overflow-x-auto rounded-lg border border-gray-200">
          <table className="w-full text-sm" aria-label="Power comparison">
            <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-600">
              <tr>
                <th className="px-3 py-2 text-left" />
                <th className="px-3 py-2 text-center">Previous<span className="block font-normal normal-case text-gray-500">{formatDate(previous.date)}</span></th>
                <th className="px-3 py-2 text-center">Latest<span className="block font-normal normal-case text-gray-500">{formatDate(latest.date)}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((r) => {
                const diff = changed.has(`${r.eye}:${r.field}`);
                return (
                  <tr key={r.label} className={diff ? "bg-amber-50" : ""}>
                    <th scope="row" className="px-3 py-1.5 text-left font-medium text-gray-700">{r.label}</th>
                    <td className="px-3 py-1.5 text-center tabular-nums text-gray-600">{r.prev || "—"}</td>
                    <td className={`px-3 py-1.5 text-center tabular-nums ${diff ? "font-bold text-amber-900" : "text-gray-900"}`}>{r.now || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {changes.length === 0 ? (
          <p className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">No change in power between these two prescriptions.</p>
        ) : (
          <ul className="space-y-1 text-sm" aria-label="What changed">
            {changes.map((c, i) => (
              <li key={i} className="rounded-md bg-amber-50 px-3 py-1.5 text-amber-900">{describeChange(c)}</li>
            ))}
          </ul>
        )}
        <div className="flex justify-end"><button className="btn-secondary" onClick={onClose}>Close</button></div>
      </div>
    </Modal>
  );
}
