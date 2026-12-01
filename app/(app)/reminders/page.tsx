"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, qs } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { MIN_VISIT_OPTIONS, REMIND_AFTER_OPTIONS, type DueCustomer } from "@/lib/reminderTypes";
import { ConfirmDialog, EmptyState, PageHeader, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";

interface Result {
  enabled: boolean;
  minDays: number;
  notRemindedDays: number;
  total: number;
  customers: DueCustomer[];
}
interface SendResult {
  sent: number;
  failed: number;
  errors: string[];
}

const CHUNK = 5; // customers per request, so the progress counter moves while a long list goes out

/** Orange up to 30 days past due, red after that */
const overdueClass = (d: number) => (d > 30 ? "bg-red-100 text-red-800" : "bg-orange-100 text-orange-800");

export default function RemindersPage() {
  const toast = useToast();
  const [data, setData] = useState<Result | null>(null);
  const [minDays, setMinDays] = useState<number | null>(null); // null = the shop's setting (until the first answer)
  const [notRemindedDays, setNotRemindedDays] = useState(30);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [sendingOne, setSendingOne] = useState<number | null>(null);
  const [failures, setFailures] = useState<string[]>([]);

  const load = useCallback(async () => {
    try {
      const r = await api<Result>(`/api/reminders/due${qs({ minDays: minDays ? String(minDays) : "", notRemindedDays: String(notRemindedDays) })}`);
      setData(r);
      if (minDays === null) setMinDays(r.minDays);
      setSelected((s) => new Set([...s].filter((id) => r.customers.some((c) => c.id === id)))); // drop picks that are no longer on the list
    } catch (e) {
      toast.error((e as Error).message);
      setData({ enabled: true, minDays: 365, notRemindedDays, total: 0, customers: [] });
    }
  }, [minDays, notRemindedDays, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const customers = data?.customers ?? [];
  const allSelected = customers.length > 0 && customers.every((c) => selected.has(c.id));
  const busy = progress !== null || sendingOne !== null;
  const toggle = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(customers.map((c) => c.id)));
  const minOptions = useMemo(() => [...new Set([...MIN_VISIT_OPTIONS, minDays ?? 365])].sort((a, b) => a - b), [minDays]);

  async function sendSelected() {
    setConfirming(false);
    const ids = customers.filter((c) => selected.has(c.id)).map((c) => c.id);
    setFailures([]);
    let sent = 0;
    const errors: string[] = [];
    setProgress({ done: 0, total: ids.length });
    for (let i = 0; i < ids.length; i += CHUNK) {
      const part = ids.slice(i, i + CHUNK);
      try {
        const r = await api<SendResult>("/api/reminders/send", { method: "POST", json: { customerIds: part } });
        sent += r.sent;
        errors.push(...r.errors);
      } catch (e) {
        errors.push(`${part.length} customer${part.length === 1 ? "" : "s"}: ${(e as Error).message}`);
      }
      setProgress({ done: Math.min(ids.length, i + CHUNK), total: ids.length });
    }
    setProgress(null);
    setSelected(new Set());
    setFailures(errors);
    (errors.length > 0 && sent === 0 ? toast.error : toast.success)(`Sent to ${sent} customer${sent === 1 ? "" : "s"}${errors.length ? `, ${errors.length} failed` : ""}`);
    await load();
  }

  async function sendOne(c: DueCustomer) {
    setSendingOne(c.id);
    setFailures([]);
    try {
      const r = await api<SendResult>("/api/reminders/send", { method: "POST", json: { customerId: c.id } });
      if (r.sent > 0) toast.success(`Reminder sent to ${c.name}`);
      else setFailures(r.errors);
      if (r.sent === 0) toast.error(r.errors[0] ?? "Could not send");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSendingOne(null);
    }
  }

  const Overdue = ({ c }: { c: DueCustomer }) => <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${overdueClass(c.daysOverdue)}`}>{c.daysOverdue}d</span>;

  return (
    <>
      <PageHeader title="📋 Annual Checkup Reminders">
        <button className="btn-secondary" onClick={load} disabled={busy}>Refresh</button>
      </PageHeader>

      <p className="mb-3 text-sm text-gray-600">
        Customers whose last visit was a year or more ago. Pick who should get the WhatsApp reminder; nothing is sent automatically.
      </p>

      <div className="card mb-4 grid gap-3 p-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="f-notrem">Show customers not reminded in last</label>
          <select id="f-notrem" className="input" value={notRemindedDays} onChange={(e) => setNotRemindedDays(Number(e.target.value))}>
            {REMIND_AFTER_OPTIONS.map((d) => <option key={d} value={d}>{d} days</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="f-min">Minimum days since last visit</label>
          <select id="f-min" className="input" value={minDays ?? 365} onChange={(e) => setMinDays(Number(e.target.value))}>
            {minOptions.map((d) => <option key={d} value={d}>{d} days</option>)}
          </select>
        </div>
      </div>

      {data === null ? (
        <Spinner />
      ) : !data.enabled ? (
        <div className="card">
          <EmptyState icon="🔕" title="The reminder list is switched off" hint="Turn on “Show annual checkup reminder list” in Settings → WhatsApp." action={<Link href="/settings" className="btn-primary">Open Settings</Link>} />
        </div>
      ) : customers.length === 0 ? (
        <div className="card">
          <EmptyState icon="✅" title="Nobody is due right now" hint="Customers appear here once their last visit is old enough." />
        </div>
      ) : (
        <>
          <p className="mb-2 text-sm text-gray-600" aria-live="polite">Showing {customers.length} customer{customers.length === 1 ? "" : "s"} due</p>

          {/* Mobile cards */}
          <ul className="space-y-2 md:hidden">
            {customers.map((c) => (
              <li key={c.id} className="card p-3">
                <div className="flex items-start gap-3">
                  <input type="checkbox" className="mt-1 h-5 w-5 accent-indigo-600" checked={selected.has(c.id)} onChange={() => toggle(c.id)} aria-label={`Select ${c.name}`} disabled={busy} />
                  <div className="min-w-0 flex-1">
                    <Link href={`/customers/${c.id}`} className="block truncate font-semibold text-indigo-700">{c.name}</Link>
                    <p className="text-sm text-gray-600">{c.mobileMasked}</p>
                    <p className="text-xs text-gray-500">Last visit {formatDate(c.lastVisit)} · reminded {c.lastReminderSentAt ? formatDate(c.lastReminderSentAt) : "never"}</p>
                  </div>
                  <Overdue c={c} />
                </div>
                <button className="btn-secondary mt-2 w-full" disabled={busy} onClick={() => sendOne(c)}>{sendingOne === c.id ? "Sending…" : "📱 Send Now"}</button>
              </li>
            ))}
          </ul>

          {/* Desktop table */}
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full" aria-label="Customers due for annual checkup">
              <thead className="border-b border-gray-200 bg-gray-50">
                <tr>
                  <th className="th w-10"><input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={allSelected} onChange={toggleAll} aria-label="Select all" disabled={busy} /></th>
                  <th className="th">Name</th><th className="th">Phone</th><th className="th">Last Visit</th><th className="th text-right">Overdue</th><th className="th">Last reminder</th><th className="th" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-gray-50">
                    <td className="td"><input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={selected.has(c.id)} onChange={() => toggle(c.id)} aria-label={`Select ${c.name}`} disabled={busy} /></td>
                    <td className="td font-medium"><Link href={`/customers/${c.id}`} className="text-indigo-700 hover:underline">{c.name}</Link></td>
                    <td className="td font-mono text-sm">{c.mobileMasked}</td>
                    <td className="td whitespace-nowrap">{formatDate(c.lastVisit)}</td>
                    <td className="td text-right"><Overdue c={c} /></td>
                    <td className="td whitespace-nowrap text-gray-600">{c.lastReminderSentAt ? formatDate(c.lastReminderSentAt) : "Never"}</td>
                    <td className="td text-right"><button className="btn-secondary min-h-0 h-9 px-3 text-sm" disabled={busy} onClick={() => sendOne(c)}>{sendingOne === c.id ? "Sending…" : "📱 Send Now"}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-gray-700 md:hidden">
              <input type="checkbox" className="h-5 w-5 accent-indigo-600" checked={allSelected} onChange={toggleAll} disabled={busy} /> Select All
            </label>
            <span className="hidden md:block" />
            <button className="btn bg-green-600 text-white hover:bg-green-700 disabled:opacity-50" disabled={selected.size === 0 || busy} onClick={() => setConfirming(true)}>
              {progress ? `Sending… ${progress.done}/${progress.total} done` : `📱 Send to Selected (${selected.size})`}
            </button>
          </div>
        </>
      )}

      {failures.length > 0 && (
        <section role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <p className="mb-1 font-semibold">Not sent:</p>
          <ul className="list-disc space-y-0.5 pl-5">{failures.map((f, i) => <li key={i}>{f}</li>)}</ul>
        </section>
      )}

      {confirming && (
        <ConfirmDialog
          title="Send reminders?"
          message={`Send WhatsApp to ${selected.size} customer${selected.size === 1 ? "" : "s"}?`}
          confirmLabel="Send"
          onConfirm={sendSelected}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  );
}
