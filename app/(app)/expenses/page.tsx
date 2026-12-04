"use client";

import { useCallback, useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import { formatDate, formatMoney, todayStr } from "@/lib/format";
import { monthEndStr, monthStartStr } from "@/lib/dates";
import type { Expense } from "@/lib/types";
import { ConfirmDialog, EmptyState, PageHeader, Spinner } from "@/components/ui";
import DownloadPdfButton from "@/components/DownloadPdfButton";
import { buildExpensePdf } from "@/lib/reportPdf";
import { useShop } from "@/components/SessionContext";
import { useToast } from "@/components/Toast";
import { BulkBar, HeaderCheck, RowCheck, bulkDeleteRequest, useBulk } from "@/components/Bulk";

interface ExpenseData {
  expenses: Expense[];
  total: number;
}

export default function ExpensesPage() {
  const toast = useToast();
  const shop = useShop();
  const [from, setFrom] = useState(monthStartStr());
  const [to, setTo] = useState(monthEndStr());
  const [data, setData] = useState<ExpenseData | null>(null);
  const [form, setForm] = useState({ name: "", amount: "", date: todayStr(), note: "" });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Expense | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [editForm, setEditForm] = useState({ name: "", amount: "", date: "", note: "" });
  const [editSaving, setEditSaving] = useState(false);
  const bulk = useBulk();

  const load = useCallback(async () => {
    try {
      setData(await api<ExpenseData>(`/api/expenses${qs({ from, to })}`));
    } catch (e) {
      toast.error((e as Error).message);
      setData({ expenses: [], total: 0 });
    }
  }, [from, to, toast]);

  useEffect(() => {
    load();
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return toast.error("Enter an expense name");
    if (!(Number(form.amount) > 0)) return toast.error("Enter a valid amount");
    setSaving(true);
    try {
      await api("/api/expenses", { method: "POST", json: form });
      toast.success("Expense added");
      setForm({ name: "", amount: "", date: form.date, note: "" });
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/api/expenses/${deleting.id}`, { method: "DELETE" });
      toast.success("Expense deleted");
      setDeleting(null);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function startEdit(x: Expense) {
    setEditing(x);
    setEditForm({ name: x.name, amount: String(x.amount), date: x.date, note: x.note ?? "" });
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    if (!editForm.name.trim()) return toast.error("Enter an expense name");
    if (!(Number(editForm.amount) > 0)) return toast.error("Enter a valid amount");
    setEditSaving(true);
    try {
      await api(`/api/expenses/${editing.id}`, { method: "PUT", json: editForm });
      toast.success("Expense updated");
      setEditing(null);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setEditSaving(false);
    }
  }

  const setEdit = (k: keyof typeof editForm) => (e: React.ChangeEvent<HTMLInputElement>) => setEditForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <>
      <PageHeader title="Expenses">
        {/* the list below (the chosen date range) as a PDF: shop name + range, Date | Expense Name | Amount | Note, and the total */}
        <DownloadPdfButton
          label="Download Report"
          disabled={!data || data.expenses.length === 0}
          onDownload={async () => {
            if (data) (await buildExpensePdf(shop, { from, to }, data.expenses, data.total)).save(`expense-report-${from}_to_${to}.pdf`);
          }}
        />
      </PageHeader>

      <form onSubmit={add} className="card mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-12">
        <div className="lg:col-span-3">
          <label className="label" htmlFor="e-name">Expense name *</label>
          <input id="e-name" className="input" value={form.name} onChange={set("name")} placeholder="e.g. Electricity" />
        </div>
        <div className="lg:col-span-2">
          <label className="label" htmlFor="e-amount">Amount *</label>
          <input id="e-amount" className="input" type="number" inputMode="decimal" min="0" step="any" value={form.amount} onChange={set("amount")} />
        </div>
        <div className="lg:col-span-2">
          <label className="label" htmlFor="e-date">Date</label>
          <input id="e-date" className="input" type="date" value={form.date} onChange={set("date")} required />
        </div>
        <div className="lg:col-span-3">
          <label className="label" htmlFor="e-note">Note</label>
          <input id="e-note" className="input" value={form.note} onChange={set("note")} placeholder="Optional" />
        </div>
        <div className="flex items-end lg:col-span-2">
          <button type="submit" className="btn-primary w-full" disabled={saving}>{saving ? "Adding…" : "+ Add"}</button>
        </div>
      </form>

      <div className="card mb-4 grid grid-cols-2 gap-3 p-3 sm:max-w-md">
        <div>
          <label className="label" htmlFor="x-from">From</label>
          <input id="x-from" type="date" className="input" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="x-to">To</label>
          <input id="x-to" type="date" className="input" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </div>
      </div>

      {data === null ? (
        <Spinner />
      ) : data.expenses.length === 0 ? (
        <div className="card">
          <EmptyState icon="💸" title="No expenses in this period" hint="Add an expense above, or change the date range." />
        </div>
      ) : (
        <>
          <p className="mb-2 text-sm text-gray-600">
            {data.expenses.length} expense{data.expenses.length === 1 ? "" : "s"} · Total <b>{formatMoney(data.total)}</b>
          </p>

          <ul className="space-y-2 md:hidden">
            {data.expenses.map((x) => (
              <li key={x.id} className="card group p-3">
                {editing?.id === x.id ? (
                  <form onSubmit={saveEdit} className="space-y-2">
                    <input className="input" value={editForm.name} onChange={setEdit("name")} placeholder="Expense name" required />
                    <div className="grid grid-cols-2 gap-2">
                      <input className="input" type="number" inputMode="decimal" min="0" step="any" value={editForm.amount} onChange={setEdit("amount")} placeholder="Amount" required />
                      <input className="input" type="date" value={editForm.date} onChange={setEdit("date")} required />
                    </div>
                    <input className="input" value={editForm.note} onChange={setEdit("note")} placeholder="Note (optional)" />
                    <div className="flex gap-2">
                      <button type="submit" className="btn-primary flex-1" disabled={editSaving}>{editSaving ? "Saving…" : "Save"}</button>
                      <button type="button" className="btn-secondary flex-1" onClick={() => setEditing(null)}>Cancel</button>
                    </div>
                  </form>
                ) : (
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 gap-2">
                      <RowCheck bulk={bulk} id={x.id} label={x.name} />
                      <div className="min-w-0">
                        <p className="font-medium">{x.name}</p>
                        <p className="text-xs text-gray-500">{formatDate(x.date)}</p>
                        {x.note && <p className="mt-1 text-sm text-gray-600">{x.note}</p>}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <span className="font-semibold">{formatMoney(x.amount)}</span>
                      <button className="btn-icon" onClick={() => startEdit(x)} aria-label={`Edit ${x.name}`}>✏️</button>
                      <button className="btn-icon" onClick={() => setDeleting(x)} aria-label={`Delete ${x.name}`}>🗑️</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>

          <div className="card hidden overflow-hidden md:block">
            <table className="w-full">
              <thead className="border-b border-gray-200 bg-gray-50">
                <tr>
                  <th className="th w-10"><HeaderCheck bulk={bulk} ids={data.expenses.map((x) => x.id)} /></th>
                  <th className="th">Date</th>
                  <th className="th">Name</th>
                  <th className="th text-right">Amount</th>
                  <th className="th">Note</th>
                  <th className="th" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {data.expenses.map((x) => (
                  editing?.id === x.id ? (
                    <tr key={x.id}>
                      <td className="td" colSpan={6}>
                        <form onSubmit={saveEdit} className="flex flex-wrap items-end gap-2">
                          <input className="input w-44" value={editForm.name} onChange={setEdit("name")} placeholder="Expense name" required />
                          <input className="input w-28" type="number" inputMode="decimal" min="0" step="any" value={editForm.amount} onChange={setEdit("amount")} placeholder="Amount" required />
                          <input className="input w-36" type="date" value={editForm.date} onChange={setEdit("date")} required />
                          <input className="input w-44" value={editForm.note} onChange={setEdit("note")} placeholder="Note (optional)" />
                          <button type="submit" className="btn-primary" disabled={editSaving}>{editSaving ? "Saving…" : "Save"}</button>
                          <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
                        </form>
                      </td>
                    </tr>
                  ) : (
                    <tr key={x.id} className={`group hover:bg-gray-50 ${bulk.has(x.id) ? "bg-indigo-50/50" : ""}`}>
                      <td className="td w-10"><RowCheck bulk={bulk} id={x.id} label={x.name} /></td>
                      <td className="td whitespace-nowrap">{formatDate(x.date)}</td>
                      <td className="td font-medium text-gray-900">{x.name}</td>
                      <td className="td text-right font-medium">{formatMoney(x.amount)}</td>
                      <td className="td text-gray-500">{x.note || "—"}</td>
                      <td className="td text-right">
                        <button className="btn-icon opacity-0 group-hover:opacity-100" onClick={() => startEdit(x)} aria-label={`Edit ${x.name}`}>✏️</button>
                        <button className="btn-icon" onClick={() => setDeleting(x)} aria-label={`Delete ${x.name}`}>🗑️</button>
                      </td>
                    </tr>
                  )
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <BulkBar
        bulk={bulk}
        noun="expense"
        recoverable={false}
        onDelete={async (ids) => {
          const r = await bulkDeleteRequest("/api/expenses/bulk", ids);
          if (r.failed?.length) toast.error(`${r.failed.length} could not be deleted: ${r.failed[0].reason}`);
          if (r.deleted > 0) toast.success(`${r.deleted} deleted`);
          await load();
        }}
      />

      {deleting && (
        <ConfirmDialog
          title="Delete expense?"
          message={`Delete "${deleting.name}" (${formatMoney(deleting.amount)})? This cannot be undone.`}
          busy={busy}
          onConfirm={remove}
          onCancel={() => setDeleting(null)}
        />
      )}
    </>
  );
}
