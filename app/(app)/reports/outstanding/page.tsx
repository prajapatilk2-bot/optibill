"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import { toCsv } from "@/lib/csv";
import { formatDate, formatMoney } from "@/lib/format";
import { whatsappNumber } from "@/lib/whatsapp";
import { EmptyState, PageHeader, SearchInput, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useShop } from "@/components/SessionContext";

interface Row {
  id: number;
  billNo: string;
  date: string;
  customerId: number | null;
  customerName: string | null;
  customerPhone: string | null;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  daysOverdue: number;
}
interface Result {
  bills: Row[];
  count: number;
  totalOutstanding: number;
}

const overdueStyle = (d: number) => (d > 30 ? "bg-red-100 text-red-800" : d > 7 ? "bg-orange-100 text-orange-800" : "bg-gray-100 text-gray-700");

export default function OutstandingPage() {
  const toast = useToast();
  const shop = useShop();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [min, setMin] = useState("");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<Result | null>(null);

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      setData(null);
      api<Result>(`/api/reports/outstanding${qs({ startDate: from, endDate: to, minAmount: min, search })}`)
        .then((d) => !cancelled && setData(d))
        .catch((e) => {
          if (!cancelled) {
            toast.error(e.message);
            setData({ bills: [], count: 0, totalOutstanding: 0 });
          }
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [from, to, min, search, toast]);

  /** wa.me link with the reminder message (no link when the bill has no phone number) */
  function reminderUrl(r: Row): string | null {
    const num = whatsappNumber(r.customerPhone);
    if (!num) return null;
    const text = `Dear ${r.customerName || "Customer"}, you have an outstanding balance of ${formatMoney(r.dueAmount)} at ${shop.shopName}. Bill No: ${r.billNo}. Please clear at your earliest convenience.`;
    return `https://wa.me/${num}?text=${encodeURIComponent(text)}`;
  }

  function exportCsv() {
    if (!data) return;
    const rows = data.bills.map((r) => ({
      Customer: r.customerName ?? "", Phone: r.customerPhone ?? "", "Bill No": r.billNo, Date: r.date.slice(0, 10), "Bill Amount": r.totalAmount, Paid: r.paidAmount, Outstanding: r.dueAmount, "Days Overdue": r.daysOverdue,
    }));
    const csv = toCsv(rows, ["Customer", "Phone", "Bill No", "Date", "Bill Amount", "Paid", "Outstanding", "Days Overdue"]);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `outstanding-dues-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  return (
    <>
      <PageHeader title="Outstanding Dues">
        <button className="btn-secondary" onClick={exportCsv} disabled={!data || data.bills.length === 0}>⬇️ Export CSV</button>
      </PageHeader>

      <div className="card mb-4 grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-4">
        <div><label className="label" htmlFor="o-from">From Date</label><input id="o-from" type="date" className="input" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label className="label" htmlFor="o-to">To Date</label><input id="o-to" type="date" className="input" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></div>
        <div><label className="label" htmlFor="o-min">Min Amount</label><input id="o-min" type="number" inputMode="decimal" min="0" step="any" className="input" placeholder="₹ 0" value={min} onChange={(e) => setMin(e.target.value)} /></div>
        <div><span className="label">Search customer</span><SearchInput value={search} onChange={setSearch} placeholder="Name, mobile or bill no" /></div>
      </div>

      {data === null ? (
        <Spinner />
      ) : data.bills.length === 0 ? (
        <div className="card"><EmptyState icon="🎉" title="No outstanding dues" hint={from || to || min || search ? "Nothing matches these filters." : "Every bill is fully paid."} /></div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-gray-200 bg-gray-50">
              <tr>
                <th className="th">Customer</th><th className="th">Phone</th><th className="th">Bill No</th><th className="th">Date</th>
                <th className="th text-right">Bill Amount</th><th className="th text-right">Paid</th><th className="th text-right">Outstanding</th>
                <th className="th text-right">Days Overdue</th><th className="th text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {data.bills.map((r) => {
                const wa = reminderUrl(r);
                return (
                  <tr key={r.id} className="hover:bg-gray-50">
                    <td className="td font-medium">{r.customerId ? <Link href={`/customers/${r.customerId}`} className="text-indigo-700 hover:underline">{r.customerName}</Link> : r.customerName || <span className="text-gray-400">Walk-in</span>}</td>
                    <td className="td whitespace-nowrap">{r.customerPhone || <span className="text-gray-400">—</span>}</td>
                    <td className="td"><Link href={`/billing/${r.id}`} className="text-indigo-700 hover:underline">{r.billNo}</Link></td>
                    <td className="td whitespace-nowrap">{formatDate(r.date)}</td>
                    <td className="td text-right tabular-nums">{formatMoney(r.totalAmount)}</td>
                    <td className="td text-right tabular-nums text-green-700">{formatMoney(r.paidAmount)}</td>
                    <td className="td text-right font-bold tabular-nums text-red-600">{formatMoney(r.dueAmount)}</td>
                    <td className="td text-right"><span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${overdueStyle(r.daysOverdue)}`}>{r.daysOverdue} day{r.daysOverdue === 1 ? "" : "s"}</span></td>
                    <td className="td text-center">
                      {wa ? (
                        <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-green-600 text-white hover:bg-green-700" aria-label={`Send WhatsApp reminder to ${r.customerName ?? "customer"} for bill ${r.billNo}`} title="Send WhatsApp reminder">
                          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.7.63.71.23 1.36.2 1.87.12.57-.08 1.76-.72 2.01-1.41.25-.69.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35zM12.05 21.5h-.01a9.45 9.45 0 0 1-4.82-1.32l-.35-.2-3.58.94.96-3.49-.22-.36a9.44 9.44 0 0 1-1.45-5.03c0-5.21 4.24-9.45 9.46-9.45 2.52 0 4.9.99 6.68 2.77a9.4 9.4 0 0 1 2.76 6.69c0 5.21-4.24 9.45-9.43 9.45z" /></svg>
                        </a>
                      ) : (
                        <span className="text-xs text-gray-400" title="No phone number">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t-2 border-gray-300 bg-gray-50">
              <tr>
                <td className="td font-semibold" colSpan={9}>
                  Total Outstanding: <span className="text-red-600">{formatMoney(data.totalOutstanding)}</span> <span className="font-normal text-gray-600">({data.count} bill{data.count === 1 ? "" : "s"})</span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </>
  );
}
