"use client";

import { useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { monthEndStr, monthStartStr } from "@/lib/dates";
import { PAYMENT_MODES, type Bill } from "@/lib/types";
import BillList from "@/components/BillList";
import GstSummary from "@/components/GstSummary";
import PaymentBreakdown, { type ModeStat } from "@/components/PaymentBreakdown";
import ExportCsvButton from "@/components/ExportCsvButton";
import { PROFIT_COLUMNS, downloadCsv, profitRows } from "@/lib/csvExport";
import { useUser } from "@/components/SessionContext";
import { isSuperAdmin } from "@/lib/roles";
import { EmptyState, PageHeader, SearchInput, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";

interface Report {
  sales: { total: number; grossTotal: number; bills: number; collected: number; due: number };
  returns: { count: number; credit: number; newItems: number; refunded: number };
  paymentBreakdown: ModeStat[];
  expenses: { total: number; count: number };
  byCategory: { category: string; subCategory: string | null; quantity: number; amount: number }[];
  net: number;
}

export default function ReportsPage() {
  const toast = useToast();
  const [from, setFrom] = useState(monthStartStr());
  const [to, setTo] = useState(monthEndStr());
  const [report, setReport] = useState<Report | null>(null);
  const [bills, setBills] = useState<Bill[] | null>(null);
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState("");
  const canExportProfit = isSuperAdmin(useUser().role);

  // Profit by product over the selected dates (every real bill in the range, with its items and their cost prices)
  async function exportProfit() {
    const all: Bill[] = [];
    for (let pg = 1; pg <= 40; pg++) {
      const r = await api<{ bills: Bill[]; totalPages: number }>(`/api/bills${qs({ from, to, type: "BILL", include: "items", page: String(pg), limit: "500" })}`);
      all.push(...r.bills);
      if (pg >= r.totalPages) break;
    }
    downloadCsv("profit", profitRows(all), [...PROFIT_COLUMNS]);
  }

  // Summary numbers depend only on the date range
  useEffect(() => {
    setReport(null);
    api<Report>(`/api/reports${qs({ from, to })}`)
      .then(setReport)
      .catch((e) => toast.error(e.message));
  }, [from, to, toast]);

  // Bill list also responds to the search / payment filters
  useEffect(() => {
    let cancelled = false;
    setBills(null);
    const t = setTimeout(() => {
      api<{ bills: Bill[] }>(`/api/bills${qs({ from, to, search, paymentMode: mode, limit: "500" })}`).then((r) => r.bills)
        .then((b) => !cancelled && setBills(b))
        .catch((e) => {
          if (!cancelled) {
            toast.error(e.message);
            setBills([]);
          }
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [from, to, search, mode, toast]);

  return (
    <>
      <PageHeader title="Reports">
        {/* Cost prices are for the owner only, so the profit export is too */}
        {canExportProfit && <ExportCsvButton title="Profit by product for the selected dates" onExport={exportProfit} />}
      </PageHeader>

      <div className="card no-print mb-4 grid grid-cols-2 gap-3 p-3 sm:max-w-md">
        <div>
          <label className="label" htmlFor="r-from">From</label>
          <input id="r-from" type="date" className="input" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="r-to">To</label>
          <input id="r-to" type="date" className="input" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </div>
      </div>

      {!report ? (
        <Spinner />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="💰 Total Sales" value={formatMoney(report.sales.total)} tone="text-indigo-700" hint={report.returns.count > 0 ? `after returns & refunds (bills ${formatMoney(report.sales.grossTotal)})` : undefined} />
            <Stat label="🧾 Number of Bills" value={String(report.sales.bills)} />
            <Stat label="💸 Total Expenses" value={formatMoney(report.expenses.total)} tone="text-red-600" hint={`${report.expenses.count} entries`} />
            <Stat label="📊 Sales − Expenses" value={formatMoney(report.net)} tone={report.net < 0 ? "text-red-600" : "text-green-700"} />
            <Stat label="✅ Amount Collected" value={formatMoney(report.sales.collected)} tone="text-green-700" hint={report.returns.refunded > 0 ? "paid on these bills, after refunds" : "paid on these bills"} />
            <Stat label="⏳ Still Due" value={formatMoney(report.sales.due)} tone={report.sales.due > 0 ? "text-red-600" : "text-gray-900"} hint="on these bills" />
            {report.returns.count > 0 && (
              <Stat label="↩️ Returns & Refunds" value={formatMoney(report.returns.refunded)} tone="text-orange-600" hint={`${report.returns.count} in this period · paid back to customers`} />
            )}
          </div>

          <section className="card mb-4 p-4">
            <h2 className="mb-1 font-semibold text-gray-800">Payment Mode Breakdown</h2>
            <p className="mb-3 text-xs text-gray-500">Money actually received, by mode (a split bill counts under each mode used). Unpaid amounts are not included.</p>
            <PaymentBreakdown stats={report.paymentBreakdown} />
            <table className="mt-4 w-full">
              <thead className="border-b border-gray-200">
                <tr>
                  <th className="th px-2">Mode</th>
                  <th className="th px-2 text-right">Bills</th>
                  <th className="th px-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {report.paymentBreakdown.map((m) => (
                  <tr key={m.mode}>
                    <td className="td px-2">{m.mode}</td>
                    <td className="td px-2 text-right">{m.count}</td>
                    <td className="td px-2 text-right font-medium">{formatMoney(m.total)}</td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className="td px-2">Total</td>
                  <td className="td px-2 text-right text-gray-400">—</td>
                  <td className="td px-2 text-right">{formatMoney(report.paymentBreakdown.reduce((s, m) => s + m.total, 0))}</td>
                </tr>
              </tbody>
            </table>
          </section>
        </>
      )}

      {/* Internal view: what sold per category / subcategory (customers never see these labels) */}
      {report && report.byCategory.length > 0 && (
        <section className="card mb-4 p-4">
          <h2 className="mb-1 font-semibold text-gray-800">Sales by Category</h2>
          <p className="mb-3 text-xs text-gray-500">Item amounts after item discounts, before any bill-level discount. Shown as billed: returns and refunds are not taken off this table (see Returns &amp; Refunds above).</p>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-gray-200">
                <tr>
                  <th className="th px-2">Category</th>
                  <th className="th px-2">SubCategory</th>
                  <th className="th px-2 text-right">Qty</th>
                  <th className="th px-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {report.byCategory.map((r, i) => (
                  <tr key={i}>
                    <td className="td px-2 font-medium text-gray-900">{r.category}</td>
                    <td className="td px-2">{r.subCategory ?? <span className="text-gray-300">—</span>}</td>
                    <td className="td px-2 text-right">{r.quantity}</td>
                    <td className="td px-2 text-right font-medium">{formatMoney(r.amount)}</td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className="td px-2" colSpan={2}>Total</td>
                  <td className="td px-2 text-right">{report.byCategory.reduce((s, r) => s + r.quantity, 0)}</td>
                  <td className="td px-2 text-right">{formatMoney(report.byCategory.reduce((s, r) => s + r.amount, 0))}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section>
        <h2 className="mb-2 font-semibold text-gray-800">Bills in this period</h2>
        <div className="mb-3 grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Bill no, customer name or mobile" />
          </div>
          <select className="input" value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Payment mode">
            <option value="">All payment modes</option>
            {PAYMENT_MODES.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </div>
        {bills === null ? (
          <Spinner />
        ) : bills.length === 0 ? (
          <div className="card">
            <EmptyState icon="🧾" title="No bills found for this selection" />
          </div>
        ) : (
          <BillList bills={bills} />
        )}
      </section>

      <GstSummary />
    </>
  );
}

function Stat({ label, value, tone = "text-gray-900", hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-medium text-gray-500 sm:text-sm">{label}</p>
      <p className={`mt-1 text-xl font-bold sm:text-2xl ${tone}`}>{value}</p>
      {hint && <p className="text-xs text-gray-500">{hint}</p>}
    </div>
  );
}
