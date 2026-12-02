"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";
import type { ClientFetchStatus, MasterBill, MasterCustomerRow } from "@/lib/masterCustomers";
import { EmptyState, PageHeader, PaymentStatusBadge } from "@/components/ui";
import { useToast } from "@/components/Toast";

type Payload = { customers: MasterCustomerRow[]; clients: ClientFetchStatus[] };
type SortKey = "name" | "clientName" | "city" | "gender" | "age" | "billCount" | "totalBilled" | "totalDue" | "lastBillDate";
const PAGE = 50;

const ageOf = (dob: string | null): number | null => {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const b = new Date(`${dob}T00:00:00`);
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return a >= 0 && a < 130 ? a : null;
};
const AGE_BANDS: Record<string, (a: number) => boolean> = { "<18": (a) => a < 18, "18-30": (a) => a >= 18 && a <= 30, "31-50": (a) => a >= 31 && a <= 50, "50+": (a) => a > 50 };
const dayOf = (iso: string) => iso.slice(0, 10);
const key = (c: MasterCustomerRow) => `${c.clientId}:${c.id}`;

/**
 * Master admin: every live client's customers in one place (name, shop, city, bills, billed / due). Each shop is asked in parallel
 * through its own /api/master/customers (licence key); one shop failing never hides the others. Click a row for that customer's last 3 bills.
 */
export default function AllCustomersPage() {
  const toast = useToast();
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  // filters
  const [clientIds, setClientIds] = useState<string[]>([]);
  const [city, setCity] = useState("");
  const [gender, setGender] = useState("");
  const [age, setAge] = useState("");
  const [high, setHigh] = useState(""); // "" | top10 | top25 | min
  const [minBilled, setMinBilled] = useState("");
  const [dueOnly, setDueOnly] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "totalBilled", dir: -1 });
  const [shown, setShown] = useState(PAGE);
  // expanded row -> its last bills
  const [open, setOpen] = useState<string | null>(null);
  const [bills, setBills] = useState<Record<string, { state: "loading" | "ok" | "error"; list?: MasterBill[]; error?: string }>>({});

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true);
      try {
        setData(await api<Payload>(`/api/admin/customers${refresh ? "?refresh=1" : ""}`));
      } catch (e) {
        toast.error((e as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [toast]
  );
  useEffect(() => {
    load();
  }, [load]);

  const all = data?.customers ?? [];
  const cities = useMemo(() => [...new Set(all.map((c) => c.city).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b)), [all]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qd = q.replace(/\D/g, "");
    const cq = city.trim().toLowerCase();
    const min = Number(minBilled);
    let rows = all.filter((c) => {
      if (clientIds.length > 0 && !clientIds.includes(c.clientId)) return false;
      if (cq && !(c.city ?? "").toLowerCase().includes(cq)) return false;
      if (gender && c.gender !== gender) return false;
      if (age) {
        const a = ageOf(c.dob);
        if (a == null || !AGE_BANDS[age](a)) return false;
      }
      if (dueOnly && !(c.totalDue > 0)) return false;
      if (from && dayOf(c.createdAt) < from) return false;
      if (to && dayOf(c.createdAt) > to) return false;
      if (high === "min" && !(min >= 0 && c.totalBilled >= min)) return false;
      if (q && !(c.name.toLowerCase().includes(q) || (qd.length >= 3 && c.phone.replace(/\D/g, "").includes(qd)))) return false;
      return true;
    });
    if (high === "top10" || high === "top25") {
      // the top share of the customers that pass the other filters, by total billed
      const n = Math.max(1, Math.ceil((rows.length * (high === "top10" ? 10 : 25)) / 100));
      rows = [...rows].sort((a, b) => b.totalBilled - a.totalBilled).slice(0, rows.length === 0 ? 0 : n);
    }
    const val = (c: MasterCustomerRow): string | number => (sort.key === "age" ? ageOf(c.dob) ?? -1 : sort.key === "lastBillDate" ? c.lastBillDate ?? "" : sort.key === "city" || sort.key === "gender" ? c[sort.key] ?? "" : c[sort.key]);
    return [...rows].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * sort.dir;
    });
  }, [all, clientIds, city, gender, age, dueOnly, from, to, high, minBilled, search, sort]);

  useEffect(() => setShown(PAGE), [clientIds, city, gender, age, dueOnly, from, to, high, minBilled, search]);

  async function toggleRow(c: MasterCustomerRow) {
    const k = key(c);
    setOpen((cur) => (cur === k ? null : k));
    if (open === k || bills[k]?.state === "ok") return;
    setBills((b) => ({ ...b, [k]: { state: "loading" } }));
    try {
      const list = await api<MasterBill[]>(`/api/admin/customers/${c.clientId}/${c.id}/bills`);
      setBills((b) => ({ ...b, [k]: { state: "ok", list } }));
    } catch (e) {
      setBills((b) => ({ ...b, [k]: { state: "error", error: (e as Error).message } }));
    }
  }

  const sortBy = (k: SortKey) => setSort((s) => (s.key === k ? { key: k, dir: (s.dir * -1) as 1 | -1 } : { key: k, dir: k === "name" || k === "clientName" || k === "city" ? 1 : -1 }));
  const arrow = (k: SortKey) => (sort.key === k ? (sort.dir === 1 ? " ▲" : " ▼") : "");
  const Th = ({ k, children, right }: { k: SortKey; children: React.ReactNode; right?: boolean }) => (
    <th className={`th ${right ? "text-right" : ""}`} aria-sort={sort.key === k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" className="font-semibold uppercase tracking-wide hover:text-indigo-700" onClick={() => sortBy(k)}>{children}{arrow(k)}</button>
    </th>
  );
  const clearFilters = () => {
    setClientIds([]); setCity(""); setGender(""); setAge(""); setHigh(""); setMinBilled(""); setDueOnly(false); setFrom(""); setTo(""); setSearch("");
  };
  const anyFilter = clientIds.length > 0 || city || gender || age || high || dueOnly || from || to || search;
  const problems = (data?.clients ?? []).filter((c) => c.state !== "ok");
  const totalBilled = filtered.reduce((s, c) => s + c.totalBilled, 0);
  const totalDue = filtered.reduce((s, c) => s + c.totalDue, 0);

  return (
    <>
      <PageHeader title="All Customers">
        <button type="button" className="btn-secondary" onClick={() => load(true)} disabled={loading}>{loading ? "Loading…" : "↻ Refresh"}</button>
      </PageHeader>
      <p className="mb-3 text-sm text-gray-600">Customers of every live client shop, read live from each shop (customer details and totals only: no prescriptions or bill items).</p>

      {problems.length > 0 && (
        <ul className="mb-3 space-y-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" aria-label="Shops that could not be read">
          {problems.map((p) => (
            <li key={p.id}><b>{p.shopName}</b>: {p.error}{p.cached ? " (older data shown)" : ""}</li>
          ))}
        </ul>
      )}

      {/* ---- filters ---- */}
      <section className="card mb-4 grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Filters">
        <div className="sm:col-span-2 lg:col-span-1">
          <label className="label" htmlFor="f-search">Search</label>
          <input id="f-search" className="input-sm" placeholder="Name or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div>
          <span className="label">Shop</span>
          <details className="relative">
            <summary className="input-sm flex cursor-pointer list-none items-center justify-between">
              <span className="truncate">{clientIds.length === 0 ? "All shops" : `${clientIds.length} selected`}</span>
              <span aria-hidden className="text-xs text-gray-400">▾</span>
            </summary>
            <div className="absolute left-0 right-0 z-20 mt-1 max-h-56 overflow-y-auto rounded-lg border border-gray-200 bg-white p-1 shadow-lg">
              {(data?.clients ?? []).map((c) => (
                <label key={c.id} className="flex min-h-[36px] cursor-pointer items-center gap-2 rounded px-2 text-sm hover:bg-gray-50">
                  <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={clientIds.includes(c.id)} onChange={(e) => setClientIds((cur) => (e.target.checked ? [...cur, c.id] : cur.filter((x) => x !== c.id)))} aria-label={`Shop ${c.shopName}`} />
                  <span className="truncate">{c.shopName}</span>
                  <span className="ml-auto text-xs text-gray-400">{c.count}</span>
                </label>
              ))}
              {(data?.clients ?? []).length === 0 && <p className="px-2 py-1.5 text-xs text-gray-400">No live shops</p>}
            </div>
          </details>
        </div>
        <div>
          <label className="label" htmlFor="f-city">City</label>
          <input id="f-city" className="input-sm" list="f-cities" placeholder="Any city" value={city} onChange={(e) => setCity(e.target.value)} />
          <datalist id="f-cities">{cities.map((c) => <option key={c} value={c} />)}</datalist>
        </div>
        <div>
          <label className="label" htmlFor="f-gender">Gender</label>
          <select id="f-gender" className="input-sm" value={gender} onChange={(e) => setGender(e.target.value)}>
            <option value="">All</option>
            <option>Male</option>
            <option>Female</option>
            <option>Other</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="f-age">Age</label>
          <select id="f-age" className="input-sm" value={age} onChange={(e) => setAge(e.target.value)}>
            <option value="">All ages</option>
            <option value="<18">Under 18</option>
            <option value="18-30">18 – 30</option>
            <option value="31-50">31 – 50</option>
            <option value="50+">50+</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="f-high">High paying</label>
          <div className="flex gap-1.5">
            <select id="f-high" className="input-sm" value={high} onChange={(e) => setHigh(e.target.value)}>
              <option value="">Any amount</option>
              <option value="top10">Top 10%</option>
              <option value="top25">Top 25%</option>
              <option value="min">Billed at least…</option>
            </select>
            {high === "min" && <input className="input-sm w-28 text-right" type="number" inputMode="decimal" min="0" placeholder="₹ min" aria-label="Minimum total billed" value={minBilled} onChange={(e) => setMinBilled(e.target.value)} />}
          </div>
        </div>
        <div className="flex items-end">
          <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} />
            Outstanding balance only
          </label>
        </div>
        <div>
          <label className="label" htmlFor="f-from">Joined from</label>
          <input id="f-from" type="date" className="input-sm" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="f-to">Joined to</label>
          <input id="f-to" type="date" className="input-sm" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="flex items-end sm:col-span-2">
          {anyFilter && <button type="button" className="btn-secondary min-h-0 h-10 px-3 text-sm" onClick={clearFilters}>Clear filters</button>}
        </div>
      </section>

      <p className="mb-2 text-sm text-gray-600" aria-live="polite" data-testid="summary">
        <b>{filtered.length}</b> of {all.length} customers · Billed <b>{formatMoney(totalBilled)}</b> · Due <b className={totalDue > 0 ? "text-red-600" : ""}>{formatMoney(totalDue)}</b>
      </p>

      {loading && !data ? (
        <div className="card h-40 animate-pulse bg-gray-100" aria-busy="true" />
      ) : filtered.length === 0 ? (
        <div className="card"><EmptyState icon="👥" title={all.length === 0 ? "No customers to show" : "No customers match these filters"} hint={all.length === 0 ? "Customers appear here once a client deployment is live." : "Try removing a filter."} /></div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[56rem]" aria-label="All customers">
            <thead className="border-b border-gray-200 bg-gray-50">
              <tr>
                <Th k="name">Customer</Th>
                <Th k="clientName">Shop</Th>
                <Th k="city">City</Th>
                <Th k="gender">Gender</Th>
                <Th k="age" right>Age</Th>
                <Th k="billCount" right>Bills</Th>
                <Th k="totalBilled" right>Total Billed</Th>
                <Th k="totalDue" right>Balance Due</Th>
                <Th k="lastBillDate">Last Bill</Th>
                <th className="th">Phone</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.slice(0, shown).map((c) => {
                const k = key(c);
                const isOpen = open === k;
                const a = ageOf(c.dob);
                const b = bills[k];
                return (
                  <Fragment key={k}>
                    <tr className={`cursor-pointer hover:bg-gray-50 ${isOpen ? "bg-indigo-50/40" : ""}`} onClick={() => toggleRow(c)} aria-expanded={isOpen}>
                      <td className="td font-medium text-gray-900">
                        <span aria-hidden className={`mr-1.5 inline-block text-xs text-gray-400 transition-transform ${isOpen ? "rotate-90" : ""}`}>▶</span>
                        {c.name}
                      </td>
                      <td className="td">{c.clientName}</td>
                      <td className="td">{c.city || <span className="text-gray-400">—</span>}</td>
                      <td className="td">{c.gender || <span className="text-gray-400">—</span>}</td>
                      <td className="td text-right">{a ?? <span className="text-gray-400">—</span>}</td>
                      <td className="td text-right">{c.billCount}</td>
                      <td className="td text-right font-medium">{formatMoney(c.totalBilled)}</td>
                      <td className={`td text-right ${c.totalDue > 0 ? "font-semibold text-red-600" : ""}`}>{formatMoney(c.totalDue)}</td>
                      <td className="td">{c.lastBillDate ? formatDate(c.lastBillDate) : <span className="text-gray-400">—</span>}</td>
                      <td className="td">{c.phone}</td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-gray-50" data-testid="bills-row">
                        <td colSpan={10} className="px-4 py-3">
                          {!b || b.state === "loading" ? (
                            <p className="text-sm text-gray-500" role="status">Loading bills…</p>
                          ) : b.state === "error" ? (
                            <p className="text-sm text-red-600" role="alert">{b.error}</p>
                          ) : b.list && b.list.length === 0 ? (
                            <p className="text-sm text-gray-500">No bills yet.</p>
                          ) : (
                            <table className="w-full max-w-2xl text-sm" aria-label={`Last bills of ${c.name}`}>
                              <thead>
                                <tr className="text-left text-xs uppercase tracking-wide text-gray-500">
                                  <th className="py-1 pr-3 font-semibold">Bill</th><th className="py-1 pr-3 font-semibold">Date</th><th className="py-1 pr-3 text-right font-semibold">Total</th><th className="py-1 pr-3 text-right font-semibold">Paid</th><th className="py-1 pr-3 text-right font-semibold">Due</th><th className="py-1 font-semibold">Status</th>
                                </tr>
                              </thead>
                              <tbody>
                                {b.list?.map((x) => (
                                  <tr key={x.id} className="border-t border-gray-200">
                                    <td className="py-1 pr-3 font-medium">{x.billNo}</td>
                                    <td className="py-1 pr-3">{formatDate(x.date)}</td>
                                    <td className="py-1 pr-3 text-right">{formatMoney(x.total)}</td>
                                    <td className="py-1 pr-3 text-right">{formatMoney(x.amountPaid)}</td>
                                    <td className={`py-1 pr-3 text-right ${x.amountDue > 0 ? "text-red-600" : ""}`}>{formatMoney(x.amountDue)}</td>
                                    <td className="py-1"><PaymentStatusBadge status={x.paymentStatus as never} /></td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {filtered.length > shown && (
            <div className="border-t border-gray-100 p-3 text-center">
              <button type="button" className="btn-secondary" onClick={() => setShown((n) => n + PAGE)}>Show more ({filtered.length - shown} left)</button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
