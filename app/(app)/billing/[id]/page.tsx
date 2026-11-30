"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import { openBillPdf } from "@/lib/pdf";
import type { Bill } from "@/lib/types";
import { EmptyState, ModeBadge, PageHeader, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";

export default function BillViewPage() {
  return (
    <Suspense>
      <BillView />
    </Suspense>
  );
}

function BillView() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const [bill, setBill] = useState<Bill | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    api<Bill>(`/api/bills/${id}`).then(setBill).catch(() => setMissing(true));
  }, [id]);

  async function pdf() {
    if (!bill) return;
    const w = window.open("", "_blank");
    try {
      await openBillPdf(bill, w);
    } catch {
      w?.close();
      toast.error("Could not generate the PDF");
    }
  }

  if (missing)
    return (
      <div className="card">
        <EmptyState icon="❓" title="Bill not found" action={<Link href="/billing" className="btn-primary">Back to bills</Link>} />
      </div>
    );
  if (!bill) return <Spinner />;

  return (
    <>
      <PageHeader title={`Bill ${bill.billNo}`}>
        <Link href="/billing" className="btn-secondary">← Back</Link>
        <button className="btn-primary" onClick={pdf}>🖨️ Print PDF</button>
      </PageHeader>

      <div className="card print-area p-4 sm:p-6">
        <div className="mb-4 hidden text-center print:block">
          <h2 className="text-2xl font-bold">Optical Shop</h2>
        </div>

        <div className="mb-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Bill No</p>
            <p className="font-semibold">{bill.billNo}</p>
            <p className="mt-2 text-xs font-medium uppercase tracking-wide text-gray-500">Date</p>
            <p>{formatDate(bill.date)} · {formatTime(bill.date)}</p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Customer</p>
            {bill.customerName || bill.customerMobile ? (
              <>
                <p className="font-semibold">
                  {bill.customerId ? (
                    <Link href={`/customers/${bill.customerId}`} className="text-indigo-700 hover:underline">{bill.customerName}</Link>
                  ) : (
                    bill.customerName || "—"
                  )}
                </p>
                <p>{bill.customerMobile}</p>
              </>
            ) : (
              <p className="text-gray-500">Walk-in</p>
            )}
          </div>
        </div>

        {/* Mobile: item cards */}
        <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 sm:hidden">
          {bill.items?.map((it) => (
            <li key={it.id} className="p-3 text-sm">
              <div className="flex justify-between gap-2">
                <span className="font-medium">{it.categoryName || "—"}</span>
                <span className="font-semibold">{formatMoney(it.total)}</span>
              </div>
              {it.description && <p className="text-gray-600">{it.description}</p>}
              <p className="text-xs text-gray-500">{it.quantity} × {formatMoney(it.price)}</p>
            </li>
          ))}
        </ul>

        {/* Tablet+ / print: table */}
        <table className="hidden w-full border border-gray-200 sm:table">
          <thead className="bg-gray-50">
            <tr>
              <th className="th">Category</th>
              <th className="th">Description</th>
              <th className="th text-center">Qty</th>
              <th className="th text-right">Price</th>
              <th className="th text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {bill.items?.map((it) => (
              <tr key={it.id}>
                <td className="td">{it.categoryName || "—"}</td>
                <td className="td">{it.description || "—"}</td>
                <td className="td text-center">{it.quantity}</td>
                <td className="td text-right">{formatMoney(it.price)}</td>
                <td className="td text-right font-medium">{formatMoney(it.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-4 flex flex-col items-end gap-1">
          <p className="text-2xl font-bold text-indigo-700">
            <span className="mr-2 text-sm font-medium text-gray-500">Grand Total</span>
            {formatMoney(bill.total)}
          </p>
          <p className="text-sm text-gray-600">
            Payment: <ModeBadge mode={bill.paymentMode} />
          </p>
        </div>

        <p className="mt-6 hidden text-center text-sm text-gray-500 print:block">Thank you for your visit</p>
      </div>
    </>
  );
}
