"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";
import { PURCHASE_STATUS_LABELS, PURCHASE_STATUS_STYLES, isPurchaseStatus, type PurchaseRow, type SupplierRow } from "@/lib/purchaseTypes";
import { EmptyState, PageHeader, Spinner } from "@/components/ui";

type Detail = SupplierRow & { purchases: (PurchaseRow & { itemCount: number })[]; totals: { count: number; spent: number; gst: number } };

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-0.5 whitespace-pre-line break-words text-gray-900">{value || "—"}</p>
    </div>
  );
}

export default function SupplierDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [s, setS] = useState<Detail | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    api<Detail>(`/api/suppliers/${id}`).then(setS).catch(() => setMissing(true));
  }, [id]);

  if (missing) return <div className="card"><EmptyState icon="❓" title="Supplier not found" action={<Link href="/suppliers" className="btn-primary">Back to suppliers</Link>} /></div>;
  if (!s) return <Spinner />;

  return (
    <>
      <PageHeader title={s.name}>
        <Link href="/suppliers" className="btn-secondary">← Back</Link>
        <Link href={`/suppliers/${s.id}/edit`} className="btn-secondary">✏️ Edit</Link>
        <Link href={`/purchases/new?supplierId=${s.id}`} className="btn-primary">+ New Purchase</Link>
      </PageHeader>

      <section className="card mb-4 grid gap-3 p-4 text-sm sm:grid-cols-2 sm:p-5">
        <Info label="Status" value={s.isActive ? "Active" : "Inactive"} />
        <Info label="GSTIN" value={s.gstin} />
        <Info label="Phone" value={s.phone ? <a href={`tel:${s.phone}`} className="text-indigo-600">{s.phone}</a> : null} />
        <Info label="Email" value={s.email ? <a href={`mailto:${s.email}`} className="text-indigo-600">{s.email}</a> : null} />
        <Info label="Address" value={[s.address, s.city, s.state].filter(Boolean).join(", ")} />
        <Info label="Bank" value={[s.bankName, s.bankAccount && `A/c ${s.bankAccount}`, s.bankIFSC && `IFSC ${s.bankIFSC}`].filter(Boolean).join(" · ")} />
        {s.notes && <div className="sm:col-span-2"><Info label="Notes" value={s.notes} /></div>}
      </section>

      <section className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="card p-4"><p className="text-xs font-medium uppercase tracking-wide text-gray-500">Purchases</p><p className="mt-1 text-2xl font-bold tabular-nums">{s.totals.count}</p></div>
        <div className="card p-4"><p className="text-xs font-medium uppercase tracking-wide text-gray-500">Total spent</p><p className="mt-1 text-2xl font-bold tabular-nums">{formatMoney(s.totals.spent)}</p></div>
        <div className="card p-4"><p className="text-xs font-medium uppercase tracking-wide text-gray-500">Total GST paid (input credit)</p><p className="mt-1 text-2xl font-bold tabular-nums text-indigo-700">{formatMoney(s.totals.gst)}</p></div>
      </section>

      {s.purchases.length === 0 ? (
        <div className="card"><EmptyState icon="🛒" title="No purchases from this supplier yet" action={<Link href={`/purchases/new?supplierId=${s.id}`} className="btn-primary">+ New Purchase</Link>} /></div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-gray-200 bg-gray-50">
              <tr><th className="th">Invoice No</th><th className="th">Date</th><th className="th text-right">Items</th><th className="th text-right">Total</th><th className="th text-right">GST</th><th className="th">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {s.purchases.map((p) => (
                <tr key={p.id} className="hover:bg-gray-50">
                  <td className="td"><Link href={`/purchases/${p.id}`} className="font-medium text-indigo-700 hover:underline">{p.invoiceNo || "(no number)"}</Link></td>
                  <td className="td whitespace-nowrap">{formatDate(p.invoiceDate)}</td>
                  <td className="td text-right tabular-nums">{p.itemCount}</td>
                  <td className="td text-right tabular-nums">{formatMoney(p.totalAmount)}</td>
                  <td className="td text-right tabular-nums">{formatMoney(p.totalGst)}</td>
                  <td className="td"><span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${isPurchaseStatus(p.status) ? PURCHASE_STATUS_STYLES[p.status] : ""}`}>{isPurchaseStatus(p.status) ? PURCHASE_STATUS_LABELS[p.status] : p.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
