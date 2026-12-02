"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, qs } from "@/lib/api";
import { downloadCsv, SALES_COLUMNS, salesRows } from "@/lib/csvExport";
import { formatDate, formatMoney } from "@/lib/format";
import { monthEndStr, monthStartStr } from "@/lib/dates";
import { CHANNELS, CHANNEL_LABELS, type SalesReport } from "@/lib/salesReport";
import { buildSalesPdf } from "@/lib/reportPdf";
import ExportCsvButton from "@/components/ExportCsvButton";
import DownloadPdfButton from "@/components/DownloadPdfButton";
import { EmptyState, PageHeader, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useShop } from "@/components/SessionContext";

/** Sales Report: every bill in a date range (default: this month) with what was paid and owed, a summary, and how the money came in. */
export default function SalesReportPage() {
  const toast = useToast();
  const shop = useShop();
  const [from, setFrom] = useState(monthStartStr());
  const [to, setTo] = useState(monthEndStr());
  const [data, setData] = useState<SalesReport | null>(null);

  useEffect(() => {
    if (!from || !to || from > to) return;
    let cancelled = false;
    setData(null);
    api<SalesReport>(`/api/reports/sales${qs({ from, to })}`)
      .then((d) => !cancelled && setData(d))
      .catch((e) => {
        if (!cancelled) {
          toast.error(e.message);
          setData({ from, to, rows: [], summary: { bills: 0, total: 0, collected: 0, outstanding: 0, byChannel: { cash: 0, upi: 0, online: 0, cod: 0, card: 0, other: 0 } } });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [from, to, toast]);

  const empty = !data || data.rows.length === 0;
  const s = data?.summary;

  return (
    <>
      <PageHeader title="Sales Report">
        <DownloadPdfButton disabled={empty} onDownload={async () => {
          if (data) (await buildSalesPdf(shop, data)).save(`sales-report-${data.from}_to_${data.to}.pdf`);
        }} />
        <ExportCsvButton disabled={empty} onExport={() => { if (data) downloadCsv("sales-report", salesRows(data), [...SALES_COLUMNS]); }} />
      </PageHeader>

      <div className="card no-print mb-4 grid max-w-md grid-cols-2 gap-3 p-3">
        <div>
          <label className="label" htmlFor="s-from">From</label>
          <input id="s-from" type="date" className="input" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="s-to">To</label>
          <input id="s-to" type="date" className="input" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </div>
      </div>

      {data === null ? (
        <Spinner />
      ) : data.rows.length === 0 ? (
        <div className="card"><EmptyState icon="🧾" title="No bills in this range" hint="Choose another date range." /></div>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Summary">
            {[
              { label: "Total bills", value: String(s!.bills), tone: "text-gray-900" },
              { label: "Total amount", value: formatMoney(s!.total), tone: "text-indigo-700" },
              { label: "Total collected", value: formatMoney(s!.collected), tone: "text-green-700" },
              { label: "Total outstanding", value: formatMoney(s!.outstanding), tone: s!.outstanding > 0 ? "text-red-600" : "text-gray-900" },
            ].map((c) => (
              <div key={c.label} className="card p-4">
                <p className="text-xs font-medium text-gray-500 sm:text-sm">{c.label}</p>
                <p className={`mt-1 text-xl font-bold tabular-nums sm:text-2xl ${c.tone}`}>{c.value}</p>
              </div>
            ))}
          </div>

          <section className="card mb-4 p-4" aria-label="Payment methods">
            <h2 className="mb-2 text-sm font-semibold text-gray-800">Money received on these bills, by payment method</h2>
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {CHANNELS.filter((c) => s!.byChannel[c] > 0 || ["cash", "upi", "online", "cod"].includes(c)).map((c, i, arr) => (
                <span key={c} className="whitespace-nowrap text-gray-700">
                  <b>{CHANNEL_LABELS[c]}</b> <span className="tabular-nums">{formatMoney(s!.byChannel[c])}</span>
                  {i < arr.length - 1 && <span className="ml-4 text-gray-300" aria-hidden="true">|</span>}
                </span>
              ))}
            </p>
          </section>

          <ul className="space-y-2 md:hidden">
            {data.rows.map((r) => (
              <li key={r.id} className="card p-3">
                <div className="flex justify-between gap-2">
                  <Link href={`/billing/${r.id}`} className="font-semibold text-indigo-700">{r.billNo}</Link>
                  <span className="text-xs text-gray-500">{formatDate(r.date)}</span>
                </div>
                <p className="text-sm text-gray-700">{r.customerName || "Walk-in"}</p>
                <p className="mt-1 flex justify-between text-sm tabular-nums"><span>Total {formatMoney(r.total)}</span><span className="text-green-700">Paid {formatMoney(r.paid)}</span><span className={r.balance > 0 ? "font-semibold text-red-600" : "text-gray-500"}>Due {formatMoney(r.balance)}</span></p>
                <p className="text-xs text-gray-500">{r.methods}</p>
              </li>
            ))}
          </ul>

          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full" aria-label="Bills">
              <thead className="border-b border-gray-200 bg-gray-50">
                <tr>
                  <th className="th">Bill No</th>
                  <th className="th">Date</th>
                  <th className="th">Customer</th>
                  <th className="th text-right">Total</th>
                  <th className="th text-right">Paid</th>
                  <th className="th text-right">Balance</th>
                  <th className="th">Payment methods</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {data.rows.map((r) => (
                  <tr key={r.id} className="hover:bg-gray-50">
                    <td className="td whitespace-nowrap font-medium"><Link href={`/billing/${r.id}`} className="text-indigo-700 hover:underline">{r.billNo}</Link></td>
                    <td className="td whitespace-nowrap">{formatDate(r.date)}</td>
                    <td className="td">{r.customerName || <span className="text-gray-400">Walk-in</span>}</td>
                    <td className="td text-right tabular-nums">{formatMoney(r.total)}</td>
                    <td className="td text-right tabular-nums text-green-700">{formatMoney(r.paid)}</td>
                    <td className={`td text-right tabular-nums ${r.balance > 0 ? "font-semibold text-red-600" : "text-gray-500"}`}>{formatMoney(r.balance)}</td>
                    <td className="td text-sm text-gray-600">{r.methods}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-gray-300 bg-gray-50 font-bold">
                <tr>
                  <td className="td" colSpan={3}>Total: {s!.bills} bill{s!.bills === 1 ? "" : "s"}</td>
                  <td className="td text-right tabular-nums">{formatMoney(s!.total)}</td>
                  <td className="td text-right tabular-nums text-green-700">{formatMoney(s!.collected)}</td>
                  <td className="td text-right tabular-nums text-red-600">{formatMoney(s!.outstanding)}</td>
                  <td className="td" />
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </>
  );
}
