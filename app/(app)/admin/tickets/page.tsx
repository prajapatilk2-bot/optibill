"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { STATUS_LABEL, STATUS_TONE, type TicketRow } from "@/lib/ticketUi";
import { formatDateTime } from "@/lib/format";
import { ISSUE_TYPES } from "@/lib/issueTypes";
import type { ClientRow } from "@/lib/clientTypes";
import { EmptyState, PageHeader } from "@/components/ui";
import { useToast } from "@/components/Toast";

/** Master admin: every support ticket sent by the client deployments. */
export default function TicketsPage() {
  const toast = useToast();
  const [status, setStatus] = useState("");
  const [issueType, setIssueType] = useState("");
  const [clientId, setClientId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const qs = useMemo(() => {
    const p = new URLSearchParams();
    if (status) p.set("status", status);
    if (issueType) p.set("issueType", issueType);
    if (clientId) p.set("clientId", clientId);
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    const s = p.toString();
    return s ? `?${s}` : "";
  }, [status, issueType, clientId, from, to]);
  const { data, error } = useSWR<TicketRow[]>(`/api/admin/tickets${qs}`);
  const { data: clients } = useSWR<ClientRow[]>("/api/admin/clients");
  useEffect(() => {
    if (error) toast.error((error as Error).message);
  }, [error, toast]);

  return (
    <>
      <PageHeader title="Support Tickets" />
      <section className="card mb-4 grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-5" aria-label="Filters">
        <div>
          <label className="label" htmlFor="t-status">Status</label>
          <select id="t-status" className="input-sm" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            <option value="OPEN">Open</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="RESOLVED">Resolved</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="t-type">Issue type</label>
          <select id="t-type" className="input-sm" value={issueType} onChange={(e) => setIssueType(e.target.value)}>
            <option value="">All</option>
            {ISSUE_TYPES.map((t) => <option key={t}>{t}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="t-shop">Shop</label>
          <select id="t-shop" className="input-sm" value={clientId} onChange={(e) => setClientId(e.target.value)}>
            <option value="">All shops</option>
            {(clients ?? []).map((c) => <option key={c.id} value={c.id}>{c.shopName}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="t-from">From</label>
          <input id="t-from" type="date" className="input-sm" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="t-to">To</label>
          <input id="t-to" type="date" className="input-sm" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </div>
      </section>

      {!data ? (
        <div className="card h-40 animate-pulse bg-gray-100" aria-busy="true" />
      ) : data.length === 0 ? (
        <div className="card"><EmptyState icon="🎫" title="No tickets" hint="Tickets sent from the shops' Help page appear here." /></div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[52rem]" aria-label="Support tickets">
            <thead className="border-b border-gray-200 bg-gray-50">
              <tr>
                <th className="th">Ticket #</th><th className="th">Shop</th><th className="th">Issue type</th><th className="th">Description</th><th className="th">Status</th><th className="th">Submitted</th><th className="th">Contact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {data.map((t) => (
                <tr key={t.id} className="hover:bg-gray-50">
                  <td className="td"><Link href={`/admin/tickets/${t.id}`} className="font-semibold text-indigo-700 hover:underline">{t.ticketCode}</Link></td>
                  <td className="td">{t.shopName}</td>
                  <td className="td">{t.issueType}</td>
                  <td className="td max-w-xs truncate" title={t.description}>{t.description.length > 70 ? `${t.description.slice(0, 70)}…` : t.description}</td>
                  <td className="td"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_TONE[t.status] ?? ""}`}>{STATUS_LABEL[t.status] ?? t.status}</span></td>
                  <td className="td whitespace-nowrap">{formatDateTime(t.createdAt)}</td>
                  <td className="td">{t.contactEmail || <span className="text-gray-400">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
