"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { PageHeader, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { STATUS_LABEL, STATUS_TONE } from "@/lib/ticketUi";

interface Detail {
  id: string;
  ticketCode: string;
  shopName: string;
  deployedUrl: string;
  clientLicenseKey: string;
  issueType: string;
  description: string;
  contactEmail: string | null;
  screenshotUrl: string | null;
  status: string;
  masterNote: string | null;
  createdAt: string;
  receivedAt: string;
  resolvedAt: string | null;
  client: { id: string; shopName: string; ownerName: string; ownerEmail: string; ownerPhone: string; deploymentUrl: string; licenseKey: string; plan: string; effectiveStatus: string; endDate: string };
}

/** Master admin: one ticket in full (with the client behind it); change its status and keep an internal note. */
export default function TicketDetailPage() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const { data, error, mutate } = useSWR<Detail>(`/api/admin/tickets/${id}`);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (data) setNote(data.masterNote ?? "");
  }, [data]);

  async function save(patch: { status?: string; masterNote?: string }, done: string) {
    setBusy(true);
    try {
      const r = await api<{ clientNotified: boolean | null }>(`/api/admin/tickets/${id}`, { method: "PUT", json: patch });
      toast.success(patch.status && r.clientNotified === false ? `${done} (the shop's app could not be told: it will see it later)` : done);
      await mutate();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p role="alert" className="card p-4 text-sm text-red-600">{(error as Error).message} · <Link href="/admin/tickets" className="underline">Back to tickets</Link></p>;
  if (!data) return <Spinner />;
  const c = data.client;
  return (
    <>
      <PageHeader title={`Ticket ${data.ticketCode}`}>
        <Link href="/admin/tickets" className="btn-secondary">← All tickets</Link>
        {data.status !== "RESOLVED" && <button className="btn-primary" disabled={busy} onClick={() => save({ status: "RESOLVED" }, "Marked resolved")}>✔ Mark Resolved</button>}
      </PageHeader>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card space-y-3 p-4 lg:col-span-2" aria-label="Ticket">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_TONE[data.status] ?? ""}`}>{STATUS_LABEL[data.status] ?? data.status}</span>
            <span className="text-sm text-gray-600">{data.issueType}</span>
            <span className="text-xs text-gray-400">Submitted {formatDateTime(data.createdAt)}</span>
            {data.resolvedAt && <span className="text-xs text-gray-400">· Resolved {formatDateTime(data.resolvedAt)}</span>}
          </div>
          <p className="whitespace-pre-wrap break-words text-gray-800" data-testid="description">{data.description}</p>
          {data.contactEmail && <p className="text-sm">Contact: <a className="text-indigo-600 hover:underline" href={`mailto:${data.contactEmail}`}>{data.contactEmail}</a></p>}
          {data.screenshotUrl && (
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Screenshot</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={data.screenshotUrl} alt="Screenshot sent with the ticket" className="max-h-96 rounded border" />
            </div>
          )}
        </section>

        <aside className="space-y-4">
          <section className="card p-4 text-sm" aria-label="Client">
            <h2 className="mb-2 font-semibold text-gray-800">Client</h2>
            <dl className="space-y-1">
              <div><dt className="inline text-gray-500">Shop: </dt><dd className="inline font-medium">{c.shopName}</dd></div>
              <div><dt className="inline text-gray-500">Owner: </dt><dd className="inline">{c.ownerName} · {c.ownerEmail} · {c.ownerPhone}</dd></div>
              <div><dt className="inline text-gray-500">Deployed URL: </dt><dd className="inline break-all">{c.deploymentUrl ? <a className="text-indigo-600 hover:underline" href={c.deploymentUrl} target="_blank" rel="noopener noreferrer">{c.deploymentUrl}</a> : "—"}</dd></div>
              <div><dt className="inline text-gray-500">Licence key: </dt><dd className="inline break-all font-mono text-xs">{c.licenseKey}</dd></div>
              <div><dt className="inline text-gray-500">Plan: </dt><dd className="inline">{c.plan} · {c.effectiveStatus} · until {c.endDate}</dd></div>
            </dl>
          </section>

          <section className="card space-y-3 p-4" aria-label="Manage">
            <div>
              <label className="label" htmlFor="tk-status">Status</label>
              <select id="tk-status" className="input" value={data.status} disabled={busy} onChange={(e) => save({ status: e.target.value }, "Status changed")}>
                <option value="OPEN">Open</option>
                <option value="IN_PROGRESS">In Progress</option>
                <option value="RESOLVED">Resolved</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="tk-note">Internal note <span className="font-normal text-gray-500">(only you see this)</span></label>
              <textarea id="tk-note" className="input" rows={4} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
              <button className="btn-secondary mt-2" disabled={busy || note === (data.masterNote ?? "")} onClick={() => save({ masterNote: note }, "Note saved")}>Save note</button>
            </div>
          </section>
        </aside>
      </div>
    </>
  );
}
