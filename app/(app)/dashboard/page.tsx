"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { formatMoney, formatTime } from "@/lib/format";
import type { Bill } from "@/lib/types";
import PaymentBreakdown, { type ModeStat } from "@/components/PaymentBreakdown";
import { EmptyState, PageHeader, PaymentStatusBadge, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/SessionContext";
import { canManageStock } from "@/lib/roles";

interface Dashboard {
  today: { sales: number; bills: number };
  month: { sales: number; bills: number; expenses: number | null };
  outstanding: { amount: number; bills: number };
  lowStock: { id: number; name: string; group: string; currentStock: number; lowStockAlert: number }[];
  paymentBreakdown: ModeStat[];
  recentBills: Bill[];
}

export default function DashboardPage() {
  const toast = useToast();
  const user = useUser();
  const [d, setD] = useState<Dashboard | null>(null);

  useEffect(() => {
    api<Dashboard>("/api/dashboard").then(setD).catch((e) => toast.error(e.message));
  }, [toast]);

  if (!d) return <Spinner />;

  const stats = [
    { label: "Today's Sales", value: formatMoney(d.today.sales), icon: "💰", tone: "text-indigo-700" },
    { label: "Today's Bills", value: String(d.today.bills), icon: "🧾", tone: "text-gray-900" },
    { label: "This Month's Sales", value: formatMoney(d.month.sales), icon: "📈", tone: "text-green-700" },
    ...(d.month.expenses !== null
      ? [{ label: "This Month's Expenses", value: formatMoney(d.month.expenses), icon: "💸", tone: "text-red-600" }]
      : []),
  ];

  return (
    <>
      <PageHeader title="Dashboard">
        <Link href="/billing/new" className="btn-primary">+ New Bill</Link>
      </PageHeader>

      <div className={`mb-4 grid grid-cols-2 gap-3 ${stats.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
        {stats.map((s) => (
          <div key={s.label} className="card p-4">
            <p className="text-xs font-medium text-gray-500 sm:text-sm">{s.icon} {s.label}</p>
            <p className={`mt-1 text-xl font-bold sm:text-2xl ${s.tone}`}>{s.value}</p>
          </div>
        ))}
      </div>

      {/* Money still owed on partial + unpaid bills (all dates) */}
      <div className={`card mb-4 flex items-center justify-between gap-3 p-4 ${d.outstanding.bills > 0 ? "border-red-200 bg-red-50" : ""}`}>
        <div>
          <p className="text-xs font-medium text-gray-500 sm:text-sm">⏳ Total Outstanding Due</p>
          <p className={`mt-1 text-2xl font-bold ${d.outstanding.bills > 0 ? "text-red-600" : "text-gray-900"}`}>{formatMoney(d.outstanding.amount)}</p>
        </div>
        <div className="text-right">
          <p className="text-2xl font-bold text-gray-900">{d.outstanding.bills}</p>
          <p className="text-xs text-gray-500">bill{d.outstanding.bills === 1 ? "" : "s"} with pending dues</p>
        </div>
      </div>

      {d.lowStock.length > 0 && (
        <section className="card mb-4 border-orange-200 p-4">
          <h2 className="mb-3 font-semibold text-gray-800">📉 Low Stock</h2>
          <ul className="divide-y divide-gray-100">
            {d.lowStock.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="block truncate font-medium text-gray-800">{c.name}</span>
                  <span className="block truncate text-xs text-gray-500">{c.group}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-gray-900">{c.currentStock} left</span>
                  {c.currentStock <= 0 ? (
                    <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-800">OUT OF STOCK</span>
                  ) : (
                    <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-bold text-orange-800">LOW</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {canManageStock(user.role) && (
            <Link href="/stock" className="mt-2 inline-block text-sm font-medium text-indigo-600 hover:underline">Manage stock →</Link>
          )}
        </section>
      )}

      <section className="card mb-4 p-4">
        <h2 className="mb-1 font-semibold text-gray-800">Today&apos;s Payment Modes</h2>
        <p className="mb-3 text-xs text-gray-500">Money received today, by mode</p>
        <PaymentBreakdown stats={d.paymentBreakdown} />
      </section>

      <section className="card">
        <h2 className="border-b border-gray-100 p-4 font-semibold text-gray-800">Recent Bills</h2>
        {d.recentBills.length === 0 ? (
          <EmptyState icon="🧾" title="No bills yet" hint="Your latest bills will appear here." action={<Link href="/billing/new" className="btn-primary">Create first bill</Link>} />
        ) : (
          <>
            <ul className="divide-y divide-gray-100 md:hidden">
              {d.recentBills.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-2 px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900">{b.billNo}</p>
                    <p className="truncate text-xs text-gray-500">{b.customerName || "Walk-in"} · {formatTime(b.date)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <p className="font-semibold">{formatMoney(b.total)}</p>
                      {b.amountDue > 0 && <p className="text-xs font-semibold text-red-600">Due {formatMoney(b.amountDue)}</p>}
                      <PaymentStatusBadge status={b.paymentStatus} />
                    </div>
                    <Link href={`/billing/${b.id}`} className="text-sm font-medium text-indigo-600">View</Link>
                  </div>
                </li>
              ))}
            </ul>
            <table className="hidden w-full md:table">
              <thead className="bg-gray-50">
                <tr>
                  <th className="th">Bill No</th>
                  <th className="th">Customer</th>
                  <th className="th text-right">Amount</th>
                  <th className="th">Payment</th>
                  <th className="th">Time</th>
                  <th className="th" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {d.recentBills.map((b) => (
                  <tr key={b.id} className="hover:bg-gray-50">
                    <td className="td font-medium text-gray-900">{b.billNo}</td>
                    <td className="td">{b.customerName || <span className="text-gray-400">Walk-in</span>}</td>
                    <td className="td whitespace-nowrap text-right font-medium">
                      {formatMoney(b.total)}
                      {b.amountDue > 0 && <span className="block text-xs font-semibold text-red-600">Due {formatMoney(b.amountDue)}</span>}
                    </td>
                    <td className="td"><PaymentStatusBadge status={b.paymentStatus} /></td>
                    <td className="td">{formatTime(b.date)}</td>
                    <td className="td text-right"><Link href={`/billing/${b.id}`} className="font-medium text-indigo-600 hover:underline">View</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>
    </>
  );
}
