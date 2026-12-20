"use client";

import { useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import ExportCsvButton from "@/components/ExportCsvButton";
import { DAILY_COLUMNS, dailyRows, downloadCsv } from "@/lib/csvExport";
import { formatDate, formatMoney, todayStr } from "@/lib/format";
import type { Bill } from "@/lib/types";
import BillList from "@/components/BillList";
import { EmptyState, PageHeader, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";

interface Daily {
  date: string;
  totalBills: number;
  totalRevenue: number;
  returnsCount?: number;
  refundedTotal?: number;
  cashTotal: number;
  upiTotal: number;
  onlineUpiTotal: number;
  cardTotal: number;
  otherTotal: number;
  creditGiven: number;
  dueCollected: number;
  receivedTotal: number;
  totalExpenses: number;
  netCash: number;
  totalProfit: number | null; // Super Admin only
  itemsWithoutCost: number;
  bills: Bill[];
}

export default function DailySalesPage() {
  const toast = useToast();
  const [date, setDate] = useState(todayStr());
  const [d, setD] = useState<Daily | null>(null);

  useEffect(() => {
    if (!date) return;
    let cancelled = false;
    setD(null);
    api<Daily>(`/api/reports/daily${qs({ date })}`)
      .then((r) => !cancelled && setD(r))
      .catch((e) => !cancelled && toast.error(e.message));
    return () => {
      cancelled = true;
    };
  }, [date, toast]);

  const cards: { label: string; value: string; tone?: string; hint?: string }[] = d
    ? [
        { label: "Total Bills", value: String(d.totalBills) },
        { label: "Revenue", value: formatMoney(d.totalRevenue), tone: "text-indigo-700", ...((d.returnsCount ?? 0) > 0 ? { hint: `after ${d.returnsCount} return${d.returnsCount === 1 ? "" : "s"} / refund${d.returnsCount === 1 ? "" : "s"} (${formatMoney(d.refundedTotal ?? 0)} paid back)` } : {}) },
        { label: "Cash", value: formatMoney(d.cashTotal), hint: "received today" },
        { label: "UPI", value: formatMoney(d.upiTotal), hint: "in store, received today" },
        { label: "Online UPI", value: formatMoney(d.onlineUpiTotal), hint: "via tracking link" },
        { label: "Card", value: formatMoney(d.cardTotal), hint: "received today" },
        { label: "Credit", value: formatMoney(d.creditGiven), tone: d.creditGiven > 0 ? "text-orange-600" : "", hint: "unpaid on today's bills" },
        { label: "Expenses", value: formatMoney(d.totalExpenses), tone: "text-red-600" },
        { label: "Net Cash", value: formatMoney(d.netCash), tone: d.netCash < 0 ? "text-red-600" : "text-green-700", hint: "received − refunds − expenses" },
        ...(d.totalProfit !== null ? [{ label: "Profit", value: formatMoney(d.totalProfit), tone: d.totalProfit < 0 ? "text-red-600" : "text-green-700", hint: d.itemsWithoutCost > 0 ? `${d.itemsWithoutCost} item(s) without cost price` : "after discounts, excl. GST" }] : []),
      ]
    : [];

  return (
    <>
      <PageHeader title="Daily Sales Summary">
        <button className="btn-secondary no-print" onClick={() => window.print()} disabled={!d}>🖨️ Print</button>
        <ExportCsvButton disabled={!d} onExport={() => { if (d) downloadCsv("daily-sales", dailyRows(d), [...DAILY_COLUMNS]); }} />
      </PageHeader>

      <div className="card no-print mb-4 inline-block p-3">
        <label className="label" htmlFor="d-date">Date</label>
        <input id="d-date" type="date" className="input" value={date} max={todayStr()} onChange={(e) => setDate(e.target.value)} />
      </div>
      <p className="mb-3 hidden text-sm text-gray-600 print:block">Daily sales for {formatDate(date)}</p>

      {!d ? (
        <Spinner />
      ) : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {cards.map((c) => (
              <div key={c.label} className="card p-4" aria-label={c.label}>
                <p className="text-xs font-medium text-gray-500 sm:text-sm">{c.label}</p>
                <p className={`mt-1 text-xl font-bold tabular-nums sm:text-2xl ${c.tone ?? "text-gray-900"}`}>{c.value}</p>
                {c.hint && <p className="text-xs text-gray-500">{c.hint}</p>}
              </div>
            ))}
          </div>
          {d.otherTotal > 0 && <p className="mb-3 text-xs text-gray-500">Other payment modes received today: {formatMoney(d.otherTotal)} (included in Net Cash).</p>}

          {/* Every payment that came in on this day, by how it was received: in the shop (recorded by you) and online from the tracking link */}
          <section className="card mb-5 p-4" aria-label="Payments received today">
            <h2 className="mb-2 text-lg font-semibold text-gray-900">Payments received {date === todayStr() ? "today" : `on ${formatDate(d.date)}`}</h2>
            <table className="w-full max-w-md text-sm">
              <tbody className="divide-y divide-gray-100">
                {([["Cash", d.cashTotal], ["UPI", d.upiTotal], ["Online UPI via link", d.onlineUpiTotal], ["Card", d.cardTotal], ...(d.otherTotal > 0 ? [["Other", d.otherTotal]] : [])] as [string, number][]).map(([label, v]) => (
                  <tr key={label}>
                    <td className="py-1.5 text-gray-700">{label}</td>
                    <td className="py-1.5 text-right font-medium tabular-nums">{formatMoney(v)}</td>
                  </tr>
                ))}
                <tr className="font-bold">
                  <td className="pt-2">Total received</td>
                  <td className="pt-2 text-right tabular-nums">{formatMoney(d.receivedTotal)}</td>
                </tr>
              </tbody>
            </table>
            <p className="mt-2 text-xs text-gray-500">
              Counts payments recorded on bills in the shop and payments customers made from their tracking link{d.dueCollected > 0 ? `, including ${formatMoney(d.dueCollected)} collected on earlier bills` : ""}.
            </p>
          </section>

          <h2 className="mb-2 text-lg font-semibold text-gray-900">Bills on {formatDate(d.date)}</h2>
          {d.bills.length === 0 ? <div className="card"><EmptyState icon="🧾" title="No bills on this day" /></div> : <BillList bills={d.bills} />}
        </>
      )}
    </>
  );
}
