"use client";

import Link from "next/link";
import { useEffect } from "react";
import { formatMoney, formatTime } from "@/lib/format";
import type { Bill } from "@/lib/types";
import PaymentBreakdown, { type ModeStat } from "@/components/PaymentBreakdown";
import { EmptyState, PageHeader, PaymentStatusBadge } from "@/components/ui";
import { DashboardSkeleton } from "@/components/Skeleton";
import useSWR from "swr";
import { useToast } from "@/components/Toast";
import { useUser, useShop } from "@/components/SessionContext";
import { hasPermission } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/roles";
import WhatsappBanner from "@/components/WhatsappBanner";
import MasterDashboard from "@/components/MasterDashboard";
import { useAppState } from "@/lib/useAppState";

interface Dashboard {
  today: { sales: number; bills: number; collected: number; returns: number; refunded: number };
  balanceToday: { total: number; count: number; byMode: { mode: string; total: number; count: number }[] };
  collectedToday: number;
  month: { sales: number; bills: number; expenses: number | null; returns: number; refunded: number };
  outstanding: { amount: number; bills: number };
  lowStock: { id: number; name: string; group: string; quantity: number; minimumStock: number; unit: string; status: "OUT" | "LOW" }[];
  paymentBreakdown: ModeStat[];
  recentBills: Bill[];
  hidden?: string[]; // the sections this person is not shown (set per person by the owner, else the shop-wide default)
}

export default function DashboardPage() {
  // The master deployment has no shop of its own: it shows the client deployments, never any sales figures
  return useUser().role === "MASTER_ADMIN" ? <MasterDashboard /> : <ShopDashboard />;
}

function ShopDashboard() {
  const toast = useToast();
  const user = useUser();
  const shop = useShop();
  // Cached (SWR): coming back to the dashboard shows the last numbers at once and refreshes them quietly.
  // The two requests start together, not one after the other.
  const sees = hasPermission(user, "edit_customers"); // same people who may open the Reminders page
  const canStock = hasPermission(user, "view_stock");

  // Dashboard section visibility: owners always see everything; staff see only what the owner configured.
  const isOwner = isSuperAdmin(user.role); // by ROLE: a staff member who was given the "Change Settings" permission is still staff here
  const { data: d, error } = useSWR<Dashboard>("/api/dashboard");
  const hiddenSections = new Set<string>(isOwner ? [] : (d?.hidden ?? shop.staffDashboardHide ?? []));
  const showSection = (key: string) => !hiddenSections.has(key);
  const { data: app } = useAppState(); // shared with the sidebar: customers due for the annual checkup
  const due = sees ? app?.reminders.count ?? 0 : 0;
  useEffect(() => {
    if (error) toast.error((error as Error).message);
  }, [error, toast]);

  if (!d) return (
    <>
      <WhatsappBanner />
      <DashboardSkeleton />
    </>
  );

  const stats = [
    { label: "Today's Sales", value: formatMoney(d.today.sales), icon: "💰", tone: "text-indigo-700" },
    { label: "Today's Bills", value: String(d.today.bills), icon: "🧾", tone: "text-gray-900" },
    // everything that came in today: what today's bills collected + old bills paid off today
    { label: "Collected Today", value: formatMoney(d.collectedToday), icon: "🏦", tone: "text-emerald-700", sub: `${formatMoney(d.today.collected)} new bills + ${formatMoney(d.balanceToday.total)} balance${d.today.refunded > 0 ? ` − ${formatMoney(d.today.refunded)} refunded` : ""}` },
    { label: "This Month's Sales", value: formatMoney(d.month.sales), icon: "📈", tone: "text-green-700" },
    ...(d.month.expenses !== null
      ? [{ label: "This Month's Expenses", value: formatMoney(d.month.expenses), icon: "💸", tone: "text-red-600" }]
      : []),
  ];

  return (
    <>
      <WhatsappBanner />
      <PageHeader title="Dashboard">
        <Link href="/billing/new" className="btn-primary">+ New Bill</Link>
      </PageHeader>

      {showSection("stats") && (
        <div className={`mb-4 grid grid-cols-2 gap-3 ${stats.length >= 5 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
          {stats.map((s) => (
            <div key={s.label} className="card p-4">
              <p className="text-xs font-medium text-gray-500 sm:text-sm">{s.icon} {s.label}</p>
              <p className={`mt-1 text-xl font-bold sm:text-2xl ${s.tone}`}>{s.value}</p>
              {"sub" in s && s.sub && <p className="mt-0.5 text-[11px] leading-tight text-gray-500">{s.sub}</p>}
            </div>
          ))}
        </div>
      )}

      {/* Daily Sales: separate card, independently controllable */}
      {showSection("daily_sales") && (
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-2">
          <div className="card p-4">
            <p className="text-xs font-medium text-gray-500 sm:text-sm">📅 Today&apos;s Sales</p>
            <p className="mt-1 text-xl font-bold text-indigo-700 sm:text-2xl">{formatMoney(d.today.sales)}</p>
            <p className="mt-0.5 text-xs text-gray-500">{d.today.bills} bill{d.today.bills === 1 ? "" : "s"} today{d.today.returns > 0 ? ` · after ${d.today.returns} return${d.today.returns === 1 ? "" : "s"} / refund${d.today.returns === 1 ? "" : "s"}` : ""}</p>
          </div>
          <div className="card p-4">
            <p className="text-xs font-medium text-gray-500 sm:text-sm">📅 Collected Today</p>
            <p className="mt-1 text-xl font-bold text-emerald-700 sm:text-2xl">{formatMoney(d.collectedToday)}</p>
            <p className="mt-0.5 text-xs text-gray-500">incl. balance payments{d.today.refunded > 0 ? ` · ${formatMoney(d.today.refunded)} refunded` : ""}</p>
          </div>
        </div>
      )}

      {/* Monthly Sales: separate card, independently controllable */}
      {showSection("monthly_sales") && (
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-2">
          <div className="card p-4">
            <p className="text-xs font-medium text-gray-500 sm:text-sm">📆 This Month&apos;s Sales</p>
            <p className="mt-1 text-xl font-bold text-green-700 sm:text-2xl">{formatMoney(d.month.sales)}</p>
            <p className="mt-0.5 text-xs text-gray-500">{d.month.bills} bill{d.month.bills === 1 ? "" : "s"} this month{d.month.returns > 0 ? ` · ${d.month.returns} return${d.month.returns === 1 ? "" : "s"} / refund${d.month.returns === 1 ? "" : "s"} (${formatMoney(d.month.refunded)} paid back)` : ""}</p>
          </div>
          {d.month.expenses !== null && (
            <div className="card p-4">
              <p className="text-xs font-medium text-gray-500 sm:text-sm">💸 This Month&apos;s Expenses</p>
              <p className="mt-1 text-xl font-bold text-red-600 sm:text-2xl">{formatMoney(d.month.expenses)}</p>
            </div>
          )}
        </div>
      )}

      {/* Money received TODAY on bills made on earlier days: it never shows in "Today's Sales" (those are today's bills only) */}
      {showSection("balance_collections") && (
        <section className="card mb-4 border-emerald-200 bg-emerald-50/50 p-4" aria-label="Balance collections today">
          <h2 className="font-semibold text-gray-800">💰 Balance Collections Today</h2>
          <p className="mt-1 text-3xl font-extrabold text-emerald-700">{formatMoney(d.balanceToday.total)}</p>
          <p className="text-sm text-gray-600">{d.balanceToday.count} payment{d.balanceToday.count === 1 ? "" : "s"}</p>
          <p className="mt-1 text-sm text-gray-800">
            {d.balanceToday.count === 0
              ? "No balance collected yet today."
              : d.balanceToday.byMode.filter((m) => m.total > 0).map((m) => `${m.mode} ${formatMoney(m.total)}`).join(" | ")}
          </p>
        </section>
      )}

      {/* Money still owed on partial + unpaid bills (all dates) */}
      {showSection("outstanding_due") && (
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
      )}

      {due > 0 && showSection("reminders") && (
        <section className="card mb-4 flex flex-wrap items-center justify-between gap-3 border-indigo-200 bg-indigo-50 p-4" aria-label="Annual checkup reminders">
          <p className="font-semibold text-indigo-900">📋 {due} customer{due === 1 ? "" : "s"} due for annual checkup</p>
          <Link href="/reminders" className="btn-primary">View List →</Link>
        </section>
      )}

      {/* Stock alerts: always shown (green when healthy) */}
      {showSection("low_stock") && (
        d.lowStock.length === 0 ? (
          <section className="card mb-4 border-green-200 bg-green-50 p-4" aria-label="Stock alerts">
            <p className="font-semibold text-green-800">✓ All stock levels are healthy</p>
          </section>
        ) : (
          <section className="card mb-4 overflow-hidden border-orange-300 p-0" aria-label="Stock alerts">
            <h2 className={`px-4 py-2.5 font-semibold ${d.lowStock.some((c) => c.status === "OUT") ? "bg-red-50 text-red-800" : "bg-orange-50 text-orange-800"}`}>
              ⚠️ Low Stock Alert ({d.lowStock.length} item{d.lowStock.length === 1 ? "" : "s"})
            </h2>
            <ul className="divide-y divide-gray-100 px-4">
              {d.lowStock.slice(0, 5).map((c) => (
                <li key={c.id} className="flex items-center gap-2 py-2 text-sm">
                  <span aria-hidden="true">{c.status === "OUT" ? "🔴" : "🟡"}</span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${c.status === "OUT" ? "bg-red-100 text-red-800" : "bg-orange-100 text-orange-800"}`}>{c.status === "OUT" ? "Out of Stock" : "Low Stock"}</span>
                  <span className="min-w-0 flex-1 truncate font-medium text-gray-800">{c.name}</span>
                  <span className="shrink-0 text-gray-600">
                    {c.quantity} {c.unit} left{c.status === "LOW" ? ` (alert at ${c.minimumStock})` : ""}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              {d.lowStock.length > 5 ? (
                canStock ? <Link href="/stock?filter=low" className="text-sm font-medium text-indigo-600 hover:underline">+{d.lowStock.length - 5} more</Link> : <span className="text-sm text-gray-500">+{d.lowStock.length - 5} more</span>
              ) : <span />}
              {canStock && <Link href="/stock?filter=low" className="btn-secondary">View All Stock</Link>}
            </div>
          </section>
        )
      )}

      {showSection("payment_modes") && (
        <section className="card mb-4 p-4">
          <h2 className="mb-1 font-semibold text-gray-800">Today&apos;s Payment Modes</h2>
          <p className="mb-3 text-xs text-gray-500">Money received today, by mode</p>
          <PaymentBreakdown stats={d.paymentBreakdown} />
        </section>
      )}

      {showSection("recent_bills") && <section className="card">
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
      </section>}
    </>
  );
}
