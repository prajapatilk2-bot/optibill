"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";
import { openPurchasePdf } from "@/lib/purchasePdf";
import { PURCHASE_STATUS_LABELS, PURCHASE_STATUS_STYLES, isPurchaseStatus, type PurchaseRow } from "@/lib/purchaseTypes";
import { EmptyState, PageHeader, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useShop } from "@/components/SessionContext";

const num = (n: number) => String(Math.round(n * 1000) / 1000);

export default function PurchaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const shop = useShop();
  const [p, setP] = useState<PurchaseRow | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    api<PurchaseRow>(`/api/purchases/${id}`).then(setP).catch(() => setMissing(true));
  }, [id]);

  if (missing) return <div className="card"><EmptyState icon="❓" title="Purchase not found" action={<Link href="/purchases" className="btn-primary">Back to purchases</Link>} /></div>;
  if (!p) return <Spinner />;

  async function pdf() {
    if (!p) return;
    const w = window.open("", "_blank"); // opened inside the click so it isn't blocked
    try {
      await openPurchasePdf(p, shop, w);
    } catch {
      w?.close();
      toast.error("Could not generate the PDF");
    }
  }

  async function receive() {
    if (!p) return;
    try {
      const r = await api<{ purchase: PurchaseRow; stockItems: number }>(`/api/purchases/${p.id}/receive`, { method: "POST" });
      setP(r.purchase);
      toast.success(`Purchase marked as received. ${r.stockItems} stock item${r.stockItems === 1 ? "" : "s"} updated.`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  const status = isPurchaseStatus(p.status) ? p.status : null;
  const addr = [p.supplier.address, p.supplier.city, p.supplier.state].filter(Boolean).join(", ");

  return (
    <>
      <PageHeader title={`Purchase ${p.invoiceNo || ""}`.trim()}>
        <Link href="/purchases" className="btn-secondary">← Back</Link>
        {p.status !== "RECEIVED" && <button className="btn bg-green-700 text-white hover:bg-green-800" onClick={receive}>✅ Mark as Received</button>}
        <button className="btn-primary" onClick={pdf}>🖨️ Print / PDF</button>
        <Link href={`/purchases/${p.id}/edit`} className="btn border border-blue-600 bg-white text-blue-700 hover:bg-blue-50">✏️ Edit</Link>
      </PageHeader>

      <section className="card mb-4 grid gap-3 p-4 text-sm sm:grid-cols-2 sm:p-5">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Supplier</p>
          <p className="mt-0.5 font-semibold"><Link href={`/suppliers/${p.supplier.id}`} className="text-indigo-700 hover:underline">{p.supplier.name}</Link></p>
          {p.supplier.gstin && <p className="text-gray-600">GSTIN {p.supplier.gstin}</p>}
          {addr && <p className="text-gray-600">{addr}</p>}
        </div>
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Invoice</p>
          <p className="mt-0.5">No: <b>{p.invoiceNo || "—"}</b></p>
          <p>Date: <b>{formatDate(p.invoiceDate)}</b></p>
          <p>Status: <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${status ? PURCHASE_STATUS_STYLES[status] : ""}`}>{status ? PURCHASE_STATUS_LABELS[status] : p.status}</span></p>
        </div>
      </section>

      <section className="card mb-4 overflow-x-auto">
        <table className="w-full">
          <thead className="border-b border-gray-200 bg-gray-50">
            <tr><th className="th">#</th><th className="th">Product</th><th className="th text-right">Qty</th><th className="th text-right">Cost / unit</th><th className="th text-right">GST %</th><th className="th text-right">GST</th><th className="th text-right">Total</th></tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {p.items.map((it, i) => (
              <tr key={it.id}>
                <td className="td text-gray-500">{i + 1}</td>
                <td className="td font-medium">{it.productName}{it.categoryName && <span className="block text-xs font-normal text-gray-500">{it.categoryName}</span>}</td>
                <td className="td whitespace-nowrap text-right tabular-nums">{num(it.qty)} {it.unit}</td>
                <td className="td text-right tabular-nums">{formatMoney(it.costPrice)}</td>
                <td className="td text-right tabular-nums">{num(it.gstRate)}%</td>
                <td className="td text-right tabular-nums">{formatMoney(it.gstAmount)}</td>
                <td className="td text-right font-semibold tabular-nums">{formatMoney(it.totalAmount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="ml-auto w-full max-w-xs space-y-1 p-4 text-sm">
          <div className="flex justify-between"><span className="text-gray-600">Subtotal</span><span className="tabular-nums">{formatMoney(p.subtotal)}</span></div>
          <div className="flex justify-between"><span className="text-gray-600">Total GST</span><span className="tabular-nums">{formatMoney(p.totalGst)}</span></div>
          <div className="flex justify-between border-t-2 border-gray-300 pt-1.5"><span className="font-bold">Grand Total</span><span className="text-xl font-bold tabular-nums text-indigo-700">{formatMoney(p.totalAmount)}</span></div>
        </div>
      </section>

      {p.notes && <section className="card p-4 text-sm"><p className="text-xs font-medium uppercase tracking-wide text-gray-500">Notes</p><p className="mt-1 whitespace-pre-line">{p.notes}</p></section>}
    </>
  );
}
