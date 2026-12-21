"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { PAYMENT_MODES, type Bill } from "@/lib/types";
import BillList from "@/components/BillList";
import { hasPermission } from "@/lib/permissions";
import { useUser } from "@/components/SessionContext";
import { BulkBar, bulkDeleteRequest, useBulk } from "@/components/Bulk";
import ExportCsvButton from "@/components/ExportCsvButton";
import { BILL_COLUMNS, billRows, downloadCsv } from "@/lib/csvExport";
import { EmptyState, PageHeader, SearchInput } from "@/components/ui";
import { RowsSkeleton } from "@/components/Skeleton";
import useSWR from "swr";
import { fresh } from "@/lib/swr";
import { useDebounce } from "@/hooks/useDebounce";
import { useToast } from "@/components/Toast";
import { ORDER_STATUSES, STATUS_LABELS, type OrderStatus } from "@/lib/orderStatus";

const LIMIT = 20;

interface Filters {
  from: string;
  to: string;
  status: "" | "PAID" | "PARTIAL" | "DUE";
  orderStatus: "" | OrderStatus;
  type: "ALL" | "BILL" | "QUOTATION";
  mode: string;
}
const NO_FILTERS: Filters = { from: "", to: "", status: "", orderStatus: "", type: "ALL", mode: "" };

interface Result {
  bills: Bill[];
  total: number;
  page: number;
  totalPages: number;
  counts: { all: number; bills: number; quotations: number };
}

export default function BillingListPage() {
  const toast = useToast();
  const canDeleteBills = hasPermission(useUser(), "delete_bills");
  const bulk = useBulk();
  const [search, setSearch] = useState(""); // what is typed; the list follows it 300 ms after typing stops
  const debouncedSearch = useDebounce(search, 300);
  const [applied, setApplied] = useState<Filters>(NO_FILTERS); // what the list uses
  const [draft, setDraft] = useState<Filters>(NO_FILTERS); // what the filter panel shows until "Apply Filters"
  const [showFilters, setShowFilters] = useState(false);
  const [page, setPage] = useState(1);

  // A new search or filter starts again from page 1
  useEffect(() => setPage(1), [debouncedSearch, applied]);
  // a ticked bill is forgotten when the list changes under it
  useEffect(() => bulk.clear(), [debouncedSearch, applied, page]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cached lists (SWR): opening the page again shows the last result at once and refreshes it quietly.
  const listKey = `/api/bills${qs({ search: debouncedSearch, startDate: applied.from, endDate: applied.to, paymentStatus: applied.status, orderStatus: applied.orderStatus, type: applied.type, paymentMode: applied.mode, page: String(page), limit: String(LIMIT) })}`;
  const { data, error, mutate: refreshList } = useSWR<Result>(listKey);
  // Stat cards follow the same search and filters (they only ever count real bills)
  const statsKey = `/api/bills/stats${qs({ search: debouncedSearch, startDate: applied.from, endDate: applied.to, paymentStatus: applied.status, orderStatus: applied.orderStatus, paymentMode: applied.mode })}`;
  const { data: stats, mutate: refreshStats } = useSWR<{ pendingOrders: number; outstandingBalance: number; billsWithDue: number }>(statsKey);
  const result: Result | undefined = data ?? (error ? { bills: [], total: 0, page: 1, totalPages: 1, counts: { all: 0, bills: 0, quotations: 0 } } : undefined);
  useEffect(() => {
    if (error) toast.error((error as Error).message);
  }, [error, toast]);
  useEffect(() => {
    if (data && data.page !== page) setPage(data.page); // the page no longer exists (e.g. after a delete)
  }, [data, page]);
  const tickRefresh = () => {
    refreshList(fresh<Result>(listKey), { revalidate: false }); // after an order status changes
    refreshStats();
  };

  const activeFilters = [applied.from, applied.to, applied.status, applied.orderStatus, applied.mode].filter(Boolean).length + (applied.type !== "ALL" ? 1 : 0);
  const filtered = !!search || activeFilters > 0;
  const bills = result?.bills;
  const counts = result?.counts;

  const setType = (type: Filters["type"]) => {
    setApplied((a) => ({ ...a, type }));
    setDraft((d) => ({ ...d, type }));
  };
  const clearAll = () => {
    setSearch("");
    setApplied(NO_FILTERS);
    setDraft(NO_FILTERS);
  };

  const tabs: { type: Filters["type"]; label: string; n?: number }[] = [
    { type: "ALL", label: "All", n: counts?.all },
    { type: "BILL", label: "Bills", n: counts?.bills },
    { type: "QUOTATION", label: "Quotations", n: counts?.quotations },
  ];
  const first = result && result.total > 0 ? (result.page - 1) * LIMIT + 1 : 0;
  const last = result ? Math.min(result.total, result.page * LIMIT) : 0;

  // Every bill that matches the current search, filters and tab (all pages, with their items), not just the 20 on screen.
  async function exportBills() {
    const all: Bill[] = [];
    for (let pg = 1; pg <= 40; pg++) {
      const r = await api<Result>(`/api/bills${qs({ search, startDate: applied.from, endDate: applied.to, paymentStatus: applied.status, orderStatus: applied.orderStatus, type: applied.type, paymentMode: applied.mode, include: "items", page: String(pg), limit: "500" })}`);
      all.push(...r.bills);
      if (pg >= r.totalPages) break;
    }
    downloadCsv("bills", billRows(all), [...BILL_COLUMNS]);
  }

  return (
    <>
      <PageHeader title="Billing">
        <ExportCsvButton disabled={!result || result.total === 0} onExport={exportBills} />
        <Link href="/billing/new-quotation" className="btn-secondary">+ New Quotation</Link>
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
          <p className={`mt-1 text-2xl font-bold ${stats && stats.outstandingBalance > 0 ? "text-red-600" : "text-gray-900"}`}>{stats ? formatMoney(stats.outstandingBalance) : "—"}</p>
          <p className="text-xs text-gray-500">{stats ? `${stats.billsWithDue} bill${stats.billsWithDue === 1 ? "" : "s"} with dues` : " "}</p>
        </div>
      </div>

      {/* Search + the collapsible filter panel */}
      <div className="card mb-3 p-3">
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <SearchInput value={search} onChange={setSearch} placeholder="Search by customer name, phone, or bill number..." />
          </div>
          <button type="button" className="btn-secondary shrink-0" aria-expanded={showFilters} onClick={() => setShowFilters((v) => !v)}>
            Filters{activeFilters > 0 ? ` (${activeFilters})` : ""} {showFilters ? "▲" : "▼"}
          </button>
        </div>

        {showFilters && (
          <form
            className="mt-3 grid gap-3 border-t border-gray-100 pt-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
            onSubmit={(e) => {
              e.preventDefault();
              setApplied(draft);
            }}
          >
            <div><label className="label" htmlFor="f-from">From</label><input id="f-from" type="date" className="input" value={draft.from} max={draft.to || undefined} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></div>
            <div><label className="label" htmlFor="f-to">To</label><input id="f-to" type="date" className="input" value={draft.to} min={draft.from || undefined} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></div>
            <div>
              <label className="label" htmlFor="f-status">Payment status</label>
              <select id="f-status" className="input" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as Filters["status"] })}>
                <option value="">All</option>
                <option value="PAID">Fully Paid</option>
                <option value="PARTIAL">Partial</option>
                <option value="DUE">Unpaid</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="f-order">Order status</label>
              <select id="f-order" className="input" value={draft.orderStatus} onChange={(e) => setDraft({ ...draft, orderStatus: e.target.value as Filters["orderStatus"] })}>
                <option value="">All</option>
                {ORDER_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="f-type">Type</label>
              <select id="f-type" className="input" value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as Filters["type"] })}>
                <option value="ALL">All</option>
                <option value="BILL">Bills</option>
                <option value="QUOTATION">Quotations</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="f-mode">Payment mode</label>
              <select id="f-mode" className="input" value={draft.mode} onChange={(e) => setDraft({ ...draft, mode: e.target.value })}>
                <option value="">All</option>
                {PAYMENT_MODES.map((m) => <option key={m}>{m}</option>)}
              </select>
            </div>
            <div className="flex gap-2 sm:col-span-2 lg:col-span-3 xl:col-span-6">
              <button type="submit" className="btn-primary">Apply Filters</button>
              <button type="button" className="btn-secondary" onClick={clearAll}>Clear</button>
            </div>
          </form>
        )}
      </div>

      {/* Tabs: All / Bills / Quotations (with counts) */}
      <div className="mb-3 grid grid-cols-3 gap-1 rounded-lg bg-gray-200 p-1" role="tablist" aria-label="Document type">
        {tabs.map((t) => (
          <button
            key={t.type}
            role="tab"
            aria-selected={applied.type === t.type}
            onClick={() => setType(t.type)}
            className={`min-h-[40px] rounded-md px-2 text-sm font-medium ${applied.type === t.type ? "bg-white text-indigo-700 shadow" : "text-gray-600"}`}
          >
            {t.label} ({t.n ?? "…"})
          </button>
        ))}
      </div>

      {bills === undefined ? (
        <RowsSkeleton rows={8} cols={6} />
      ) : bills.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="🧾"
            title={filtered ? "No results match your search or filters" : applied.type === "QUOTATION" ? "No quotations yet" : "No bills yet"}
            hint={filtered ? undefined : "Create your first one to see it here."}
            action={filtered ? <button className="btn-secondary" onClick={clearAll}>Clear search &amp; filters</button> : <Link href={applied.type === "QUOTATION" ? "/billing/new-quotation" : "/billing/new"} className="btn-primary">{applied.type === "QUOTATION" ? "+ New Quotation" : "+ New Bill"}</Link>}
          />
        </div>
      ) : (
        <>
          <p className="mb-2 text-sm text-gray-600" aria-live="polite">Showing {first === last ? last : `${first}–${last}`} of {result!.total} result{result!.total === 1 ? "" : "s"}</p>
          <BillList bills={bills} onStatusChange={tickRefresh} bulk={canDeleteBills ? bulk : undefined} />
          {canDeleteBills && (
            <BulkBar
              bulk={bulk}
              noun="bill"
              onDelete={async (ids) => {
                const r = await bulkDeleteRequest("/api/bills/bulk", ids);
                if (r.failed?.length) toast.error(`${r.failed.length} could not be deleted: ${r.failed[0].reason}`);
                if (r.deleted > 0) toast.success(`${r.deleted} deleted`);
                tickRefresh();
              }}
            />
          )}

          {result!.totalPages > 1 && (
            <nav className="mt-4 flex items-center justify-center gap-3" aria-label="Pagination">
              <button className="btn-secondary" disabled={result!.page <= 1} onClick={() => setPage(result!.page - 1)}>← Prev</button>
              <span className="text-sm text-gray-700">Page {result!.page} of {result!.totalPages}</span>
              <button className="btn-secondary" disabled={result!.page >= result!.totalPages} onClick={() => setPage(result!.page + 1)}>Next →</button>
            </nav>
          )}
        </>
      )}
    </>
  );
}
