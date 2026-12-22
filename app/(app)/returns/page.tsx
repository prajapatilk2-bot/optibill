"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { formatDate, formatMoney } from "@/lib/format";
import { monthEndStr, monthStartStr } from "@/lib/dates";
import { useUser } from "@/components/SessionContext";
import { hasPermission } from "@/lib/permissions";
import { EmptyState, PageHeader, SearchInput, Spinner } from "@/components/ui";
import { useDebounce } from "@/hooks/useDebounce";
import type { Bill, BillReturnRow } from "@/lib/types";

interface Row extends BillReturnRow {
  bill: { id: number; billNo: string; customerName: string | null };
}
interface Res {
  rows: Row[];
  totals: { count: number; credit: number; newItems: number; refunded: number; extra: number; refundCash: number; refundUpi: number; refundCard: number; refundOther: number; scrapCost: number | null };
  truncated: boolean;
}

const TYPE_LABEL = { REFUND: "Refund", RETURN: "Return + refund", EXCHANGE: "Exchange" } as const;

export default function ReturnsPage() {
  const user = useUser();
  const [q, setQ] = useState("");
  const dq = useDebounce(q.trim(), 300);
  const [from, setFrom] = useState(monthStartStr());
  const [to, setTo] = useState(monthEndStr());
  const allowed = hasPermission(user, "manage_returns");
  const { data: found } = useSWR<{ bills: Bill[] }>(allowed && dq ? `/api/bills?type=BILL&limit=8&search=${encodeURIComponent(dq)}` : null);
  const { data, error } = useSWR<Res>(allowed ? `/api/returns?from=${from}&to=${to}` : null);

  if (!allowed) return <p className="p-6 text-sm text-gray-600">You do not have permission to handle returns and refunds.</p>;

  return (
    <>
      <PageHeader title="Returns, Refunds & Exchanges" />

      <section className="card mb-4 p-4">
        <p className="mb-2 text-sm font-medium text-gray-900">Find the bill</p>
        <SearchInput value={q} onChange={setQ} placeholder="Bill number, customer name or mobile" />
        {dq && (
          <ul className="mt-3 divide-y divide-gray-100 rounded-lg border border-gray-200">
            {!found ? (
              <li className="p-3 text-sm text-gray-500">Searching…</li>
            ) : found.bills.length === 0 ? (
              <li className="p-3 text-sm text-gray-500">No bill found</li>
            ) : (
              found.bills.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                  <span>
                    <b>{b.billNo}</b> · {b.customerName || "Walk-in"} · {formatDate(b.date)} · {formatMoney(b.total)}
                    {b.amountDue > 0 && <span className="text-red-600"> · due {formatMoney(b.amountDue)}</span>}
                  </span>
                  <span className="flex gap-2">
                    <Link href={`/billing/${b.id}`} className="btn-secondary">Open bill</Link>
                    <Link href={`/billing/${b.id}/return`} className="btn-primary">Refund / Return / Exchange</Link>
                  </span>
                </li>
              ))
            )}
          </ul>
        )}
      </section>

      <section className="card p-4">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <div><label className="label" htmlFor="rt-from">From</label><input id="rt-from" type="date" className="input" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></div>
          <div><label className="label" htmlFor="rt-to">To</label><input id="rt-to" type="date" className="input" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} /></div>
        </div>
        {error ? (
          <p className="text-sm text-red-600">{(error as Error).message}</p>
        ) : !data ? (
          <Spinner />
        ) : data.rows.length === 0 ? (
          <EmptyState title="No returns in this period" />
        ) : (
          <>
            <div className="mb-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              <div className="rounded-lg bg-gray-50 p-2"><p className="text-xs text-gray-500">Entries</p><p className="font-semibold">{data.totals.count}</p></div>
              <div className="rounded-lg bg-gray-50 p-2"><p className="text-xs text-gray-500">Paid back</p><p className="font-semibold">{formatMoney(data.totals.refunded)}</p><p className="text-xs text-gray-500">Cash {formatMoney(data.totals.refundCash)} · UPI {formatMoney(data.totals.refundUpi)}{data.totals.refundCard + data.totals.refundOther > 0 ? ` · Other ${formatMoney(data.totals.refundCard + data.totals.refundOther)}` : ""}</p></div>
              <div className="rounded-lg bg-gray-50 p-2"><p className="text-xs text-gray-500">Extra collected (exchanges)</p><p className="font-semibold">{formatMoney(data.totals.extra)}</p></div>
              {data.totals.scrapCost !== null && <div className="rounded-lg bg-gray-50 p-2"><p className="text-xs text-gray-500">Scrap loss (cost)</p><p className="font-semibold">{formatMoney(data.totals.scrapCost)}</p></div>}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-gray-500"><th className="th">No.</th><th className="th">Date</th><th className="th">Bill</th><th className="th">Type</th><th className="th">Items</th><th className="th text-right">Paid back</th></tr></thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r.id} className="border-t border-gray-100 align-top">
                      <td className="td">{r.returnNo}</td>
                      <td className="td">{formatDate(r.date)}</td>
                      <td className="td"><Link className="text-blue-700 hover:underline" href={`/billing/${r.bill.id}`}>{r.bill.billNo}</Link><span className="block text-xs text-gray-500">{r.bill.customerName || "Walk-in"}</span></td>
                      <td className="td">{TYPE_LABEL[r.type]}</td>
                      <td className="td text-xs">{r.items.length === 0 ? "—" : r.items.map((i) => `${i.direction === "IN" ? "↩" : "➡"} ${i.description} ×${i.quantity}${i.direction === "IN" ? ` (${i.disposition === "SCRAP" ? "scrap" : "stock"})` : ""}`).join(", ")}</td>
                      <td className="td text-right">{formatMoney(r.refundAmount)}{r.extraAmount > 0 && <span className="block text-xs text-green-700">+{formatMoney(r.extraAmount)} collected</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.truncated && <p className="mt-2 text-xs text-gray-500">Showing the latest 500. Narrow the dates to see the rest.</p>}
          </>
        )}
      </section>
    </>
  );
}
