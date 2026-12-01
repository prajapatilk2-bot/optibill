"use client";

import { useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import { toCsv } from "@/lib/csv";
import { formatDate, formatMoney, todayStr } from "@/lib/format";
import type { Bill } from "@/lib/types";
import BillList from "@/components/BillList";
import { EmptyState, PageHeader, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";

interface Daily {
  date: string;
  totalBills: number;
  totalRevenue: number;
  cashTotal: number;
  upiTotal: number;
  cardTotal: number;
  otherTotal: number;
  creditGiven: number;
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
        { label: "Revenue", value: formatMoney(d.totalRevenue), tone: "text-indigo-700" },
        { label: "Cash", value: formatMoney(d.cashTotal), hint: "received today" },
        { label: "UPI", value: formatMoney(d.upiTotal), hint: "received today" },
        { label: "Card", value: formatMoney(d.cardTotal), hint: "received today" },
        { label: "Credit", value: formatMoney(d.creditGiven), tone: d.creditGiven > 0 ? "text-orange-600" : "", hint: "unpaid on today's bills" },
        { label: "Expenses", value: formatMoney(d.totalExpenses), tone: "text-red-600" },
        { label: "Net Cash", value: formatMoney(d.netCash), tone: d.netCash < 0 ? "text-red-600" : "text-green-700", hint: "received − expenses" },
        ...(d.totalProfit !== null ? [{ label: "Profit", value: formatMoney(d.totalProfit), tone: d.totalProfit < 0 ? "text-red-600" : "text-green-700", hint: d.itemsWithoutCost > 0 ? `${d.itemsWithoutCost} item(s) without cost price` : "after discounts, excl. GST" }] : []),
      ]
    : [];

  function exportCsv() {
    if (!d) return;
    const summary = [
      { Item: "Total Bills", Value: d.totalBills }, { Item: "Revenue", Value: d.totalRevenue }, { Item: "Cash (received)", Value: d.cashTotal }, { Item: "UPI (received)", Value: d.upiTotal },
      { Item: "Card (received)", Value: d.cardTotal }, { Item: "Other (received)", Value: d.otherTotal }, { Item: "Credit", Value: d.creditGiven }, { Item: "Expenses", Value: d.totalExpenses }, { Item: "Net Cash", Value: d.netCash },
      ...(d.totalProfit !== null ? [{ Item: "Profit", Value: d.totalProfit }] : []),
    ];
    const csv = toCsv(summary, ["Item", "Value"]) + "\r\n" + toCsv(
      d.bills.map((b) => ({ "Bill No": b.billNo, Customer: b.customerName ?? "Walk-in", Total: b.total, Paid: b.amountPaid, Due: b.amountDue, Status: b.paymentStatus })),
      ["Bill No", "Customer", "Total", "Paid", "Due", "Status"]
    ).replace("﻿", "");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `daily-sales-${d.date}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  return (
    <>
      <PageHeader title="Daily Sales Summary">
        <button className="btn-secondary no-print" onClick={() => window.print()} disabled={!d}>🖨️ Print</button>
        <button className="btn-secondary no-print" onClick={exportCsv} disabled={!d}>⬇️ Export CSV</button>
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

          <h2 className="mb-2 text-lg font-semibold text-gray-900">Bills on {formatDate(d.date)}</h2>
          {d.bills.length === 0 ? <div className="card"><EmptyState icon="🧾" title="No bills on this day" /></div> : <BillList bills={d.bills} />}
        </>
      )}
    </>
  );
}
