"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { planLabel } from "@/lib/subscriptionDates";
import { statusBadge, type ClientRow } from "@/lib/clientTypes";
import { ConfirmDialog, EmptyState, Modal, PageHeader, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";

export default function ClientsPage() {
  const toast = useToast();
  const [clients, setClients] = useState<ClientRow[] | null>(null);
  const [suspending, setSuspending] = useState<ClientRow | null>(null);
  const [dateFor, setDateFor] = useState<{ client: ClientRow; activate: boolean } | null>(null);
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false); // "Test Annual Reminders" confirmation

  const load = useCallback(async () => {
    try {
      setClients(await api<ClientRow[]>("/api/admin/clients"));
    } catch (e) {
      toast.error((e as Error).message);
      setClients([]);
    }
  }, [toast]);
  useEffect(() => {
    load();
  }, [load]);

  async function update(c: ClientRow, json: Record<string, unknown>, done: string) {
    setBusy(true);
    try {
      await api(`/api/admin/clients/${c.id}`, { method: "PUT", json });
      toast.success(done);
      setSuspending(null);
      setDateFor(null);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function testReminders() {
    setBusy(true);
    try {
      const r = await api<{ message: string; sent: number; skipped?: string }>("/api/admin/test-annual-reminders", { method: "POST" });
      (r.skipped ? toast.error : toast.success)(r.message);
      setTesting(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Activate: straight away, unless the subscription has ended (then a new expiry date is needed first)
  function activate(c: ClientRow) {
    if (c.daysLeft === 0) {
      setDateFor({ client: c, activate: true });
      setDate("");
    } else update(c, { status: "ACTIVE" }, `${c.shopName} activated`);
  }

  const actions = (c: ClientRow) => (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-sm font-medium">
      <Link href={`/admin/clients/${c.id}`} className="text-indigo-600 hover:underline">View</Link>
      {c.status === "SUSPENDED" || c.effectiveStatus === "EXPIRED" ? (
        <button className="text-green-700 hover:underline" onClick={() => activate(c)}>Activate</button>
      ) : (
        <button className="text-red-600 hover:underline" onClick={() => setSuspending(c)}>Suspend</button>
      )}
      <button
        className="text-indigo-600 hover:underline"
        onClick={() => {
          setDateFor({ client: c, activate: false });
          setDate(c.endDate);
        }}
      >
        Edit Expiry
      </button>
    </div>
  );

  return (
    <>
      <PageHeader title="Clients">
        <button className="btn-secondary" onClick={() => setTesting(true)}>Test Annual Reminders</button>
        <Link href="/admin/clients/new" className="btn-primary">+ New Client</Link>
      </PageHeader>

      {clients === null ? (
        <Spinner />
      ) : clients.length === 0 ? (
        <div className="card">
          <EmptyState icon="🏢" title="No clients yet" hint="Add each shop you deploy OptiBill for, to track its subscription." action={<Link href="/admin/clients/new" className="btn-primary">+ New Client</Link>} />
        </div>
      ) : (
        <>
          <ul className="space-y-2 md:hidden">
            {clients.map((c) => {
              const b = statusBadge(c);
              return (
                <li key={c.id} className="card p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{c.shopName}</p>
                      <p className="text-sm text-gray-600">{c.ownerName} · {c.ownerPhone}</p>
                      <p className="text-xs text-gray-500">{planLabel(c.plan)} · expires {formatDate(c.endDate)}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${b.className}`}>{b.label}</span>
                  </div>
                  <div className="mt-3">{actions(c)}</div>
                </li>
              );
            })}
          </ul>

          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full">
              <thead className="border-b border-gray-200 bg-gray-50">
                <tr>
                  <th className="th">Shop Name</th>
                  <th className="th">Owner</th>
                  <th className="th">Phone</th>
                  <th className="th">Plan</th>
                  <th className="th">Expiry</th>
                  <th className="th">Status</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {clients.map((c) => {
                  const b = statusBadge(c);
                  return (
                    <tr key={c.id} className="hover:bg-gray-50">
                      <td className="td font-medium text-gray-900">{c.shopName}</td>
                      <td className="td">{c.ownerName}</td>
                      <td className="td">{c.ownerPhone}</td>
                      <td className="td">{planLabel(c.plan)}</td>
                      <td className="td whitespace-nowrap">{formatDate(c.endDate)}</td>
                      <td className="td"><span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${b.className}`}>{b.label}</span></td>
                      <td className="td">{actions(c)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {testing && (
        <ConfirmDialog
          title="Run the annual reminders now?"
          message="This really sends the annual eye-checkup WhatsApp message to every customer of this deployment who is due one today (the same job the daily cron runs)."
          confirmLabel="Send now"
          busy={busy}
          onConfirm={testReminders}
          onCancel={() => setTesting(false)}
        />
      )}

      {suspending && (
        <ConfirmDialog
          title="Suspend client?"
          message={`${suspending.shopName} will be locked out of OptiBill until you activate it again.`}
          confirmLabel="Suspend"
          busy={busy}
          onConfirm={() => update(suspending, { status: "SUSPENDED" }, `${suspending.shopName} suspended`)}
          onCancel={() => setSuspending(null)}
        />
      )}

      {dateFor && (
        <Modal title={dateFor.activate ? `Activate ${dateFor.client.shopName}` : `Edit expiry — ${dateFor.client.shopName}`} onClose={() => setDateFor(null)}>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!date) return toast.error("Choose a date");
              update(dateFor.client, dateFor.activate ? { endDate: date, status: "ACTIVE" } : { endDate: date }, "Expiry updated");
            }}
          >
            {dateFor.activate && <p className="text-sm text-gray-600">This subscription has ended. Choose the new last valid day to activate it.</p>}
            <div>
              <label className="label" htmlFor="exp-date">Subscription ends on (last valid day)</label>
              <input id="exp-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} autoFocus />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="btn-secondary" onClick={() => setDateFor(null)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
