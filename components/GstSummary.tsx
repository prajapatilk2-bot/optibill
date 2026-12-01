"use client";

import { useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { monthEndStr, monthStartStr } from "@/lib/dates";
import { Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";

interface Summary {
  outputGst: number;
  inputGst: number;
  netPayable: number;
  outputTaxable: number;
  inputTaxable: number;
  byRate: { rate: number; outputTaxable: number; outputGst: number; inputTaxable: number; inputGst: number; net: number }[];
}

const signed = (n: number) => (n < 0 ? `−${formatMoney(-n)}` : formatMoney(n)); // −₹22.50 rather than ₹-22.50

/** Reports → GST Summary: tax collected on bills (output) minus tax paid on purchases (input) for a date range. */
export default function GstSummary() {
  const toast = useToast();
  const [from, setFrom] = useState(monthStartStr());
  const [to, setTo] = useState(monthEndStr());
  const [d, setD] = useState<Summary | null>(null);

  useEffect(() => {
    if (!from || !to || from > to) return;
    let cancelled = false;
    setD(null);
    api<Summary>(`/api/reports/gst${qs({ from, to })}`)
      .then((r) => !cancelled && setD(r))
      .catch((e) => !cancelled && toast.error(e.message));
    return () => {
      cancelled = true;
    };
  }, [from, to, toast]);

  const credit = d ? d.netPayable < 0 : false;

  return (
    <section className="card mt-6 p-4 sm:p-5" aria-label="GST Summary">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-semibold text-gray-900">GST Summary</h2>
          <p className="text-xs text-gray-500">Output GST (collected on bills) minus Input GST (paid on purchases). Helps with the monthly GST return.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div><label className="label" htmlFor="gst-from">From</label><input id="gst-from" type="date" className="input-sm" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
          <div><label className="label" htmlFor="gst-to">To</label><input id="gst-to" type="date" className="input-sm" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
      </div>

      {!d ? (
        <Spinner className="py-4" />
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-gray-200 p-3"><p className="text-xs font-medium uppercase tracking-wide text-gray-500">Output GST (collected)</p><p className="mt-1 text-xl font-bold tabular-nums">{formatMoney(d.outputGst)}</p></div>
            <div className="rounded-lg border border-gray-200 p-3"><p className="text-xs font-medium uppercase tracking-wide text-gray-500">Input GST (paid to suppliers)</p><p className="mt-1 text-xl font-bold tabular-nums">{formatMoney(d.inputGst)}</p></div>
            <div className={`rounded-lg border p-3 ${credit ? "border-green-300 bg-green-50" : "border-indigo-300 bg-indigo-50"}`}>
              <p className="text-xs font-medium uppercase tracking-wide text-gray-600">{credit ? "Net GST credit (carry forward)" : "Net GST payable"}</p>
              <p className={`mt-1 text-xl font-bold tabular-nums ${credit ? "text-green-700" : "text-indigo-700"}`}>{formatMoney(Math.abs(d.netPayable))}</p>
            </div>
          </div>

          {d.byRate.length === 0 ? (
            <p className="text-sm text-gray-500">No GST on bills or purchases in this period.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-gray-200">
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="th">GST rate</th><th className="th text-right">Sales (taxable)</th><th className="th text-right">Output GST</th>
                    <th className="th text-right">Purchases (taxable)</th><th className="th text-right">Input GST</th><th className="th text-right">Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {d.byRate.map((r) => (
                    <tr key={r.rate}>
                      <td className="td font-medium">{r.rate}%</td>
                      <td className="td text-right tabular-nums">{formatMoney(r.outputTaxable)}</td>
                      <td className="td text-right tabular-nums">{formatMoney(r.outputGst)}</td>
                      <td className="td text-right tabular-nums">{formatMoney(r.inputTaxable)}</td>
                      <td className="td text-right tabular-nums">{formatMoney(r.inputGst)}</td>
                      <td className={`td text-right font-medium tabular-nums ${r.net < 0 ? "text-green-700" : ""}`}>{signed(r.net)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-gray-300 bg-gray-50 font-semibold">
                  <tr>
                    <td className="td">Total</td>
                    <td className="td text-right tabular-nums">{formatMoney(d.outputTaxable)}</td>
                    <td className="td text-right tabular-nums">{formatMoney(d.outputGst)}</td>
                    <td className="td text-right tabular-nums">{formatMoney(d.inputTaxable)}</td>
                    <td className="td text-right tabular-nums">{formatMoney(d.inputGst)}</td>
                    <td className="td text-right tabular-nums">{signed(d.netPayable)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          <p className="mt-2 text-xs text-gray-500">Net GST payable = Output GST − Input GST. A negative amount is credit to carry forward. Purchases count by invoice date, whatever their status.</p>
        </>
      )}
    </section>
  );
}
