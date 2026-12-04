"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api, qs } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";
import { PURCHASE_STATUS_LABELS, PURCHASE_STATUS_STYLES, isPurchaseStatus, type PurchaseRow, type SupplierRow } from "@/lib/purchaseTypes";
import { EmptyState, PageHeader, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { BulkBar, HeaderCheck, RowCheck, bulkDeleteRequest, useBulk } from "@/components/Bulk";
import { useUser } from "@/components/SessionContext";
import { hasPermission } from "@/lib/permissions";

type Row = PurchaseRow & { itemCount: number };

export default function PurchasesPage() {
  const toast = useToast();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [supplierId, setSupplierId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const canDelete = hasPermission(useUser(), "edit_purchases");
  const bulk = useBulk();
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    api<SupplierRow[]>("/api/suppliers").then(setSuppliers).catch(() => {});
  }, []);
  useEffect(() => {
    let cancelled = false;
    setRows(null);
    api<Row[]>(`/api/purchases${qs({ supplierId, from, to })}`)
      .then((d) => !cancelled && setRows(d))
      .catch((e) => {
        if (!cancelled) {
          toast.error(e.message);
          setRows([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [supplierId, from, to, toast, reloadTick]);
  useEffect(() => bulk.clear(), [supplierId, from, to]); // eslint-disable-line react-hooks/exhaustive-deps

  const totals = useMemo(() => ({ amount: (rows ?? []).reduce((s, r) => s + r.totalAmount, 0), gst: (rows ?? []).reduce((s, r) => s + r.totalGst, 0) }), [rows]);
  const badge = (s: string) => <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${isPurchaseStatus(s) ? PURCHASE_STATUS_STYLES[s] : ""}`}>{isPurchaseStatus(s) ? PURCHASE_STATUS_LABELS[s] : s}</span>;
  const filtered = !!(supplierId || from || to);

  return (
    <>
      <PageHeader title="Purchases">
        <Link href="/purchases/new" className="btn-primary">+ New Purchase</Link>
      </PageHeader>

      <div className="card mb-4 grid gap-3 p-3 sm:grid-cols-4">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="f-sup">Supplier</label>
          <select id="f-sup" className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">All suppliers</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div><label className="label" htmlFor="f-from">From</label><input id="f-from" type="date" className="input" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label className="label" htmlFor="f-to">To</label><input id="f-to" type="date" className="input" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></div>
      </div>

      {rows === null ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <div className="card"><EmptyState icon="🛒" title={filtered ? "No purchases match" : "No purchases yet"} hint={filtered ? "Try a different supplier or dates." : "Record what you buy from suppliers, with the GST you pay."} action={!filtered && <Link href="/purchases/new" className="btn-primary">+ New Purchase</Link>} /></div>
      ) : (
        <>
          <p className="mb-2 text-sm text-gray-600">{rows.length} purchase{rows.length === 1 ? "" : "s"} · total <b>{formatMoney(totals.amount)}</b> · GST <b>{formatMoney(totals.gst)}</b></p>
          <ul className="space-y-2 md:hidden">
            {rows.map((p) => (
              <li key={p.id} className="card group p-4">
                {canDelete && <div className="mb-2"><RowCheck bulk={bulk} id={p.id} label={`purchase ${p.invoiceNo || ""}`} /></div>}
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/purchases/${p.id}`} className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-indigo-700">{p.invoiceNo || "(no invoice no.)"}</p>
                    <p className="truncate text-sm text-gray-700">{p.supplier.name}</p>
                    <p className="text-xs text-gray-500">{formatDate(p.invoiceDate)} · {p.itemCount} item{p.itemCount === 1 ? "" : "s"}</p>
                  </Link>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold tabular-nums">{formatMoney(p.totalAmount)}</p>
                    <p className="text-xs text-gray-500">GST {formatMoney(p.totalGst)}</p>
                    <div className="mt-1 flex items-center justify-end gap-2">
                      {badge(p.status)}
                      <Link href={`/purchases/${p.id}/edit`} className="text-xs text-blue-600 hover:underline">✏️ Edit</Link>
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full">
              <thead className="border-b border-gray-200 bg-gray-50">
                <tr>{canDelete && <th className="th w-10"><HeaderCheck bulk={bulk} ids={rows.map((p) => p.id)} /></th>}<th className="th">Invoice No</th><th className="th">Date</th><th className="th">Supplier</th><th className="th text-right">Items</th><th className="th text-right">Total</th><th className="th text-right">GST</th><th className="th">Status</th><th className="th w-16"></th></tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((p) => (
                  <tr key={p.id} className={`group hover:bg-gray-50 ${bulk.has(p.id) ? "bg-indigo-50/50" : ""}`}>
                    {canDelete && <td className="td w-10"><RowCheck bulk={bulk} id={p.id} label={`purchase ${p.invoiceNo || ""}`} /></td>}
                    <td className="td"><Link href={`/purchases/${p.id}`} className="font-medium text-indigo-700 hover:underline">{p.invoiceNo || "(no number)"}</Link></td>
                    <td className="td whitespace-nowrap">{formatDate(p.invoiceDate)}</td>
                    <td className="td">{p.supplier.name}</td>
                    <td className="td text-right tabular-nums">{p.itemCount}</td>
                    <td className="td text-right tabular-nums">{formatMoney(p.totalAmount)}</td>
                    <td className="td text-right tabular-nums">{formatMoney(p.totalGst)}</td>
                    <td className="td">{badge(p.status)}</td>
                    <td className="td w-16 text-center">
                      <Link href={`/purchases/${p.id}/edit`} className="text-sm text-blue-600 opacity-0 hover:underline group-hover:opacity-100" title="Edit purchase">✏️</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {canDelete && (
        <BulkBar
          bulk={bulk}
          noun="purchase"
          note="Stock that a received purchase added is taken back."
          onDelete={async (ids) => {
            const r = await bulkDeleteRequest("/api/purchases/bulk", ids);
            if (r.failed?.length) toast.error(`${r.failed.length} could not be deleted: ${r.failed[0].reason}`);
            if (r.deleted > 0) toast.success(`${r.deleted} deleted`);
            setReloadTick((n) => n + 1);
          }}
        />
      )}
    </>
  );
}
