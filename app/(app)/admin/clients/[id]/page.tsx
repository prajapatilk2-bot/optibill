"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { hasExpiry } from "@/lib/subscriptionDates";
import { statusBadge, type ClientLogRow, type ClientRow } from "@/lib/clientTypes";
import { ConfirmDialog, EmptyState, PageHeader, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";

type Detail = ClientRow & { logs: ClientLogRow[] };

const LOG_LABELS: Record<string, string> = {
  CREATED: "Created", SUSPENDED: "Suspended", ACTIVATED: "Activated", EXTENDED: "Expiry changed", EXPIRED: "Expired", REMINDER: "Reminder sent", UPDATED: "Details updated",
};

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-0.5 break-words text-gray-900">{value || "—"}</p>
    </div>
  );
}

export default function ClientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const [c, setC] = useState<Detail | null>(null);
  const [missing, setMissing] = useState(false);
  const [date, setDate] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState("");
  const [confirmSuspend, setConfirmSuspend] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api<Detail>(`/api/admin/clients/${id}`);
      setC(d);
      setDate(d.endDate);
      setNotes(d.notes ?? "");
    } catch {
      setMissing(true);
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  async function update(what: string, json: Record<string, unknown>, done: string) {
    setBusy(what);
    try {
      await api(`/api/admin/clients/${id}`, { method: "PUT", json });
      toast.success(done);
      setConfirmSuspend(false);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function remind() {
    setBusy("remind");
    try {
      const r = await api<{ whatsapp: string; whatsappError?: string; email: string }>(`/api/admin/clients/${id}/remind`, { method: "POST" });
      const parts = [`WhatsApp ${r.whatsapp}${r.whatsapp === "failed" && r.whatsappError ? ` (${r.whatsappError})` : ""}`, `email ${r.email === "skipped" ? "skipped (SMTP not set up)" : r.email}`];
      (r.whatsapp === "failed" || r.email === "failed" ? toast.error : toast.success)(`Reminder: ${parts.join(", ")}`);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  if (missing) return <div className="card"><EmptyState icon="❓" title="Client not found" action={<Link href="/admin/clients" className="btn-primary">Back to clients</Link>} /></div>;
  if (!c) return <Spinner />;

  const badge = statusBadge(c);
  const suspended = c.status === "SUSPENDED";
  const timed = hasExpiry(c.endDate); // plans are not used: only older clients still have a real expiry date
  const ended = timed && c.daysLeft === 0;
  const prefill = c.settingsPrefill ?? {};
  const envBlock = `LICENSE_KEY=${c.licenseKey}\nLICENSE_SERVER_URL=${typeof window !== "undefined" ? window.location.origin : ""}`;

  return (
    <>
      <PageHeader title={c.shopName}>
        <Link href="/admin/clients" className="btn-secondary">← Back</Link>
      </PageHeader>

      {/* Status + actions */}
      <section className="card mb-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className={`rounded-full px-3 py-1 text-sm font-semibold ${badge.className}`}>{badge.label}</span>
            <p className="mt-2 text-sm text-gray-700">
              {suspended ? "Suspended — locked out." : !timed ? "Full access." : ended ? <>Ended on <b>{formatDate(c.endDate)}</b>.</> : <>Ends on <b>{formatDate(c.endDate)}</b> · <b>{c.daysLeft}</b> day{c.daysLeft === 1 ? "" : "s"} left</>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {suspended || ended ? (
              <button className="btn bg-green-600 text-white hover:bg-green-700" disabled={!!busy || ended} title={ended ? "Set a new expiry date first" : undefined} onClick={() => update("activate", { status: "ACTIVE" }, "Client activated")}>
                Activate
              </button>
            ) : (
              <button className="btn border border-red-600 bg-white text-red-600 hover:bg-red-50" disabled={!!busy} onClick={() => setConfirmSuspend(true)}>
                Suspend Now
              </button>
            )}
            {timed && <button className="btn-secondary" disabled={!!busy} onClick={remind}>{busy === "remind" ? "Sending…" : "📩 Send Renewal Reminder"}</button>}
          </div>
        </div>

        {timed && (
        <form
          className="mt-4 flex flex-wrap items-end gap-2 border-t border-gray-100 pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!date) return toast.error("Choose a date");
            update("extend", { endDate: date }, "Subscription updated");
          }}
        >
          <div>
            <label className="label" htmlFor="ext-date">Extend subscription — new last valid day</label>
            <input id="ext-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <button type="submit" className="btn-primary" disabled={!!busy}>{busy === "extend" ? "Saving…" : "Extend Subscription"}</button>
        </form>
        )}
        {timed && suspended && <p className="mt-2 text-xs text-gray-500">Extending doesn&apos;t lift a suspension — press Activate too.</p>}
      </section>

      {/* Info */}
      <section className="card mb-4 grid gap-3 p-4 text-sm sm:grid-cols-2 sm:p-5">
        <Info label="Owner" value={c.ownerName} />
        <Info label="Phone" value={<a href={`tel:${c.ownerPhone}`} className="text-indigo-600">{c.ownerPhone}</a>} />
        <Info label="Email" value={<a href={`mailto:${c.ownerEmail}`} className="text-indigo-600">{c.ownerEmail}</a>} />
        <Info label="Deployment" value={c.deploymentUrl ? <a href={c.deploymentUrl} target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">{c.deploymentUrl}</a> : <span className="text-gray-500">Not deployed yet</span>} />
        <Info label="Created" value={formatDate(c.createdAt)} />
        <div className="sm:col-span-2">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Environment variables for their deployment</p>
          <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all rounded bg-gray-100 p-2 text-xs">{envBlock}</pre>
          <button type="button" className="mt-1 text-xs font-semibold text-indigo-600 hover:underline" onClick={() => navigator.clipboard.writeText(envBlock).then(() => toast.success("Copied"), () => toast.error("Could not copy"))}>
            Copy
          </button>
        </div>
        {Object.keys(prefill).length > 0 && (
          <div className="sm:col-span-2">
            <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Store settings pre-filled</p>
            <p className="mt-0.5 text-gray-700">{Object.entries(prefill).map(([k, v]) => `${k}: ${v}`).join(" · ")}</p>
          </div>
        )}
      </section>

      {/* Notes */}
      <section className="card mb-4 p-4 sm:p-5">
        <label className="label" htmlFor="c-notes">Notes <span className="font-normal text-gray-500">(internal)</span></label>
        <textarea id="c-notes" className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
        <div className="mt-2 flex justify-end">
          <button className="btn-primary" disabled={!!busy || notes === (c.notes ?? "")} onClick={() => update("notes", { notes }, "Notes saved")}>{busy === "notes" ? "Saving…" : "Save notes"}</button>
        </div>
      </section>

      {/* History */}
      <section className="card p-4 sm:p-5">
        <h2 className="mb-2 font-semibold text-gray-900">History</h2>
        {c.logs.length === 0 ? (
          <p className="text-sm text-gray-500">Nothing yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {c.logs.map((l) => (
              <li key={l.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2 text-sm">
                <span><b>{LOG_LABELS[l.action] ?? l.action}</b>{l.detail ? <span className="text-gray-600"> — {l.detail}</span> : null}</span>
                <span className="text-xs text-gray-500">{formatDateTime(l.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {confirmSuspend && (
        <ConfirmDialog
          title="Suspend client?"
          message={`${c.shopName} will be locked out of OptiBill until you activate it again.`}
          confirmLabel="Suspend"
          busy={busy === "suspend"}
          onConfirm={() => update("suspend", { status: "SUSPENDED" }, "Client suspended")}
          onCancel={() => setConfirmSuspend(false)}
        />
      )}
    </>
  );
}
