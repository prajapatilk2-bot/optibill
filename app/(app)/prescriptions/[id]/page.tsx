"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";
import type { Prescription } from "@/lib/types";
import { EmptyState, PageHeader, Spinner } from "@/components/ui";
import { useShop } from "@/components/SessionContext";

export default function PrescriptionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const shop = useShop();
  const [rx, setRx] = useState<Prescription | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    api<Prescription>(`/api/prescriptions/${id}`).then(setRx).catch(() => setMissing(true));
  }, [id]);

  if (missing)
    return (
      <div className="card">
        <EmptyState icon="❓" title="Prescription not found" action={<Link href="/prescriptions" className="btn-primary">Back</Link>} />
      </div>
    );
  if (!rx) return <Spinner />;

  const v = (s: string | null) => s || "—";

  return (
    <>
      <PageHeader title="Prescription">
        <Link href="/prescriptions" className="btn-secondary">← Back</Link>
        <Link href={`/prescriptions/${rx.id}/edit`} className="btn-secondary">✏️ Edit</Link>
        <button className="btn-primary" onClick={() => window.print()}>🖨️ Print</button>
      </PageHeader>

      {rx.linkedBill && (
        <section className="card no-print mb-4 flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
          <div>
            <h2 className="mb-1 font-semibold text-gray-800">🧾 Linked Bill</h2>
            <p className="font-medium text-indigo-700">{rx.linkedBill.billNo}</p>
            <p className="text-gray-600">
              {formatDate(rx.linkedBill.date)} · {formatMoney(rx.linkedBill.total)}
            </p>
          </div>
          <Link href={`/billing/${rx.linkedBill.id}`} className="btn-secondary">View Bill</Link>
        </section>
      )}

      <div className="card print-area p-4 sm:p-6">
        <div className="mb-4 border-b border-gray-200 pb-3 text-center">
          <h2 className="text-xl font-bold text-indigo-700 print:text-black">{shop.shopName}</h2>
          <p className="text-sm text-gray-500">Eye Prescription</p>
          {shop.address && <p className="text-xs text-gray-500">{shop.address}</p>}
          {shop.phone && <p className="text-xs text-gray-500">Phone: {shop.phone}</p>}
        </div>

        <div className="mb-5 grid gap-3 text-sm sm:grid-cols-3">
          <Field label="Name" value={rx.customerId ? <Link href={`/customers/${rx.customerId}`} className="text-indigo-700 hover:underline print:text-black">{rx.name}</Link> : rx.name} />
          <Field label="Mobile" value={v(rx.mobile)} />
          <Field label="Date" value={formatDate(rx.date)} />
        </div>

        <table className="mb-5 w-full border border-gray-200 text-center">
          <thead className="bg-gray-50">
            <tr>
              <th className="th text-left" />
              <th className="th text-center">SPH</th>
              <th className="th text-center">CYL</th>
              <th className="th text-center">AXIS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            <tr>
              <td className="td text-left font-semibold">Right (OD)</td>
              <td className="td">{v(rx.odSph)}</td>
              <td className="td">{v(rx.odCyl)}</td>
              <td className="td">{v(rx.odAxis)}</td>
            </tr>
            <tr>
              <td className="td text-left font-semibold">Left (OS)</td>
              <td className="td">{v(rx.osSph)}</td>
              <td className="td">{v(rx.osCyl)}</td>
              <td className="td">{v(rx.osAxis)}</td>
            </tr>
          </tbody>
        </table>

        <div className="mb-5 grid grid-cols-2 gap-3 text-sm">
          <Field label="ADD" value={v(rx.add)} />
          <Field label="PD" value={v(rx.pd)} />
        </div>
        <Field label="Remarks" value={<span className="whitespace-pre-line">{v(rx.remarks)}</span>} />
      </div>
    </>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-0.5 text-gray-900">{value}</p>
    </div>
  );
}
