"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { PAYMENT_MODES, type Bill } from "@/lib/types";
import { PAYMENT_STATUSES, PAYMENT_STATUS_LABELS } from "@/lib/payments";
import BillList from "@/components/BillList";
import { EmptyState, PageHeader, SearchInput, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";

export default function BillingListPage() {
  const toast = useToast();
  const [bills, setBills] = useState<Bill[] | null>(null);
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [paymentMode, setPaymentMode] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("");
  const [stats, setStats] = useState<{ pendingOrders: number; outstandingBalance: number; billsWithDue: number } | null>(null);
  const [statsTick, setStatsTick] = useState(0); // bump to refresh the cards (e.g. after an order status changes)

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const data = await api<Bill[]>(`/api/bills${qs({ search, from, to, paymentMode, paymentStatus })}`);
        if (!cancelled) setBills(data);
      } catch (e) {
        if (!cancelled) {
          toast.error((e as Error).message);
          setBills([]);
        }
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [search, from, to, paymentMode, paymentStatus, toast]);

  // Stat cards follow the same filters as the list
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      api<{ pendingOrders: number; outstandingBalance: number; billsWithDue: number }>(
        `/api/bills/stats${qs({ search, from, to, paymentMode, paymentStatus })}`
      )
        .then((d) => !cancelled && setStats(d))
        .catch(() => {});
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [search, from, to, paymentMode, paymentStatus, statsTick]);

  const filtered = !!(search || from || to || paymentMode || paymentStatus);
  const sum = (bills ?? []).reduce((s, b) => s + b.total, 0);
  const due = (bills ?? []).reduce((s, b) => s + b.amountDue, 0);

  return (
    <>
      <PageHeader title="Billing">
        <Link href="/billing/new" className="btn-primary">+ New Bill</Link>
      </PageHeader>

      <div className="mb-4 grid grid-cols-2 gap-3">
        <div className="card p-4">
          <p className="text-xs font-medium text-gray-500 sm:text-sm">📦 Pending Orders</p>
          <p className="mt-1 text-2xl font-bold text-gray-900">{stats ? stats.pendingOrders : "—"}</p>
          <p className="text-xs text-gray-500">not delivered yet</p>
        </div>
        <div className={`card p-4 ${stats && stats.outstandingBalance > 0 ? "border-red-200 bg-red-50" : ""}`}>
          <p className="text-xs font-medium text-gray-500 sm:text-sm">⏳ Outstanding Balance</p>
          <p className={`mt-1 text-2xl font-bold ${stats && stats.outstandingBalance > 0 ? "text-red-600" : "text-gray-900"}`}>
            {stats ? formatMoney(stats.outstandingBalance) : "—"}
          </p>
          <p className="text-xs text-gray-500">{stats ? `${stats.billsWithDue} bill${stats.billsWithDue === 1 ? "" : "s"} with dues` : " "}</p>
        </div>
      </div>

      <div className="card mb-4 grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2 lg:col-span-4">
          <SearchInput value={search} onChange={setSearch} placeholder="Bill no, customer name or mobile" />
        </div>
        <div className="sm:col-span-2 lg:col-span-4">
          <div className="grid grid-cols-4 gap-1 rounded-lg bg-gray-200 p-1" role="radiogroup" aria-label="Payment status">
            {[["", "All"], ...PAYMENT_STATUSES.map((st) => [st, PAYMENT_STATUS_LABELS[st]])].map(([value, label]) => (
              <button
                key={value || "all"}
                type="button"
                role="radio"
                aria-checked={paymentStatus === value}
                onClick={() => setPaymentStatus(value)}
                className={`min-h-[40px] rounded-md text-sm font-medium ${paymentStatus === value ? "bg-white text-indigo-700 shadow" : "text-gray-600"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="label" htmlFor="f-from">From</label>
          <input id="f-from" type="date" className="input" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="f-to">To</label>
          <input id="f-to" type="date" className="input" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="f-mode">Payment mode</label>
          <select id="f-mode" className="input" value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
            <option value="">All</option>
            {PAYMENT_MODES.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </div>
        {filtered && (
          <div className="flex items-end">
            <button
              className="btn-secondary w-full"
              onClick={() => {
                setSearch("");
                setFrom("");
                setTo("");
                setPaymentMode("");
                setPaymentStatus("");
              }}
            >
              Clear filters
            </button>
          </div>
        )}
      </div>

      {bills === null ? (
        <Spinner />
      ) : bills.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="🧾"
            title={filtered ? "No bills match your filters" : "No bills yet"}
            hint={filtered ? undefined : "Create your first bill to see it here."}
            action={!filtered && <Link href="/billing/new" className="btn-primary">+ New Bill</Link>}
          />
        </div>
      ) : (
        <>
          <p className="mb-2 text-sm text-gray-600">
            {bills.length} bill{bills.length === 1 ? "" : "s"} · {formatMoney(sum)}
            {due > 0 && <span className="font-semibold text-red-600"> · {formatMoney(due)} due</span>}
          </p>
          <BillList bills={bills} onStatusChange={() => setStatsTick((n) => n + 1)} />
        </>
      )}
    </>
  );
}
