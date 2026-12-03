"use client";

import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { formatDateTime } from "@/lib/format";
import { SECURITY_EVENTS } from "@/lib/securityEvents";
import type { SecurityRow } from "@/app/api/admin/security-logs/route";
import { EmptyState, PageHeader } from "@/components/ui";
import { useToast } from "@/components/Toast";

interface Payload {
  logs: SecurityRow[];
  shops: { id: string; shopName: string; ok: boolean; error?: string }[];
}
const TONE: Record<string, string> = {
  LOGIN_SUCCESS: "bg-green-100 text-green-800",
  LOGIN_FAIL: "bg-amber-100 text-amber-800",
  ACCOUNT_LOCKED: "bg-red-100 text-red-700",
  PASSWORD_CHANGED: "bg-blue-100 text-blue-800",
  PASSWORD_RESET: "bg-blue-100 text-blue-800",
  PERMISSION_DENIED: "bg-orange-100 text-orange-800",
  SUSPICIOUS_REQUEST: "bg-red-100 text-red-700",
};
const PAGE = 100;

/** Master admin: security events of this deployment and of every live client shop. */
export default function SecurityLogsPage() {
  const toast = useToast();
  const { data, error, isLoading } = useSWR<Payload>("/api/admin/security-logs", { revalidateOnFocus: false });
  const [type, setType] = useState("");
  const [shop, setShop] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(PAGE);
  useEffect(() => {
    if (error) toast.error((error as Error).message);
  }, [error, toast]);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data?.logs ?? []).filter((r) => (!type || r.eventType === type) && (!shop || r.shopName === shop) && (!from || r.createdAt.slice(0, 10) >= from) && (!to || r.createdAt.slice(0, 10) <= to) && (!s || r.ip.toLowerCase().includes(s) || r.details.toLowerCase().includes(s)));
  }, [data, type, shop, from, to, q]);
  useEffect(() => setShown(PAGE), [type, shop, from, to, q]);
  const problems = (data?.shops ?? []).filter((x) => !x.ok);

  return (
    <>
      <PageHeader title="Security Logs" />
      <p className="mb-3 text-sm text-gray-600">Logins, lockouts, password changes and refused requests of this deployment and every live shop (kept 90 days).</p>
      {problems.length > 0 && (
        <ul className="mb-3 space-y-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" aria-label="Shops that could not be read">
          {problems.map((p) => <li key={p.id}><b>{p.shopName}</b>: {p.error}</li>)}
        </ul>
      )}
      <section className="card mb-4 grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-5" aria-label="Filters">
        <div>
          <label className="label" htmlFor="s-type">Event</label>
          <select id="s-type" className="input-sm" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All events</option>
            {SECURITY_EVENTS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="s-shop">Shop</label>
          <select id="s-shop" className="input-sm" value={shop} onChange={(e) => setShop(e.target.value)}>
            <option value="">All shops</option>
            {(data?.shops ?? []).map((s) => <option key={s.id}>{s.shopName}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="s-from">From</label>
          <input id="s-from" type="date" className="input-sm" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="s-to">To</label>
          <input id="s-to" type="date" className="input-sm" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="s-q">Search IP / details</label>
          <input id="s-q" className="input-sm" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </section>
      {isLoading && !data ? (
        <div className="card h-40 animate-pulse bg-gray-100" aria-busy="true" />
      ) : rows.length === 0 ? (
        <div className="card"><EmptyState icon="🛡️" title="No events" hint="Nothing matches these filters." /></div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[52rem]" aria-label="Security events">
            <thead className="border-b border-gray-200 bg-gray-50">
              <tr><th className="th">When</th><th className="th">Event</th><th className="th">Shop</th><th className="th">IP</th><th className="th">User</th><th className="th">Details</th></tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.slice(0, shown).map((r) => (
                <tr key={r.key}>
                  <td className="td whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
                  <td className="td"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[r.eventType] ?? "bg-gray-100 text-gray-700"}`}>{r.eventType}</span></td>
                  <td className="td">{r.shopName}</td>
                  <td className="td font-mono text-xs">{r.ip}</td>
                  <td className="td">{r.userId ?? <span className="text-gray-400">—</span>}</td>
                  <td className="td break-words">{r.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > shown && <div className="border-t border-gray-100 p-3 text-center"><button className="btn-secondary" onClick={() => setShown((n) => n + PAGE)}>Show more ({rows.length - shown} left)</button></div>}
        </div>
      )}
    </>
  );
}
