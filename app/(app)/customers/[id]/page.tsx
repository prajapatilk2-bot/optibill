"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { eyeSummary, formatDate, formatMoney } from "@/lib/format";
import type { Bill, Customer, Prescription } from "@/lib/types";
import CustomerFormModal from "@/components/CustomerForm";
import RxCompareModal from "@/components/RxCompareModal";
import { customerDeleteMessage, customerDeleteUrl } from "@/lib/customerDelete";
import { ConfirmDialog, EmptyState, PageHeader, PaymentStatusBadge, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/SessionContext";
import { hasPermission } from "@/lib/permissions";
import { STATUS_STYLES, isOrderStatus, statusLabel } from "@/lib/orderStatus";

type Detail = Customer & {
  bills: Bill[];
  prescriptions: Prescription[];
  lastReminderSentAt?: string | null;
  lastVisit?: string | null;
  sameNumber?: { id: number; name: string }[]; // the other customers on this mobile number
  reminder?: { enabled: boolean; days: number; nextDate: string | null };
};

export default function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const me = useUser();
  const canEdit = hasPermission(me, "edit_customers"); // Edit and reminders
  const canDelete = hasPermission(me, "delete_customers");
  const [deleting, setDeleting] = useState(false);
  const [rxCount, setRxCount] = useState(0); // prescriptions that go with the customer (asked when the dialog opens)
  const [reminding, setReminding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [customer, setCustomer] = useState<Detail | null>(null);
  const [missing, setMissing] = useState(false);
  const [tab, setTab] = useState<"history" | "rx">("history");
  const [editing, setEditing] = useState(false);
  const [comparing, setComparing] = useState(false);

  const load = useCallback(async () => {
    try {
      setCustomer(await api<Detail>(`/api/customers/${id}`));
    } catch {
      setMissing(true);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (missing)
    return (
      <div className="card">
        <EmptyState icon="❓" title="Customer not found" action={<Link href="/customers" className="btn-primary">Back to customers</Link>} />
      </div>
    );
  if (!customer) return <Spinner />;

  async function sendReminder() {
    setReminding(true);
    try {
      await api(`/api/customers/${id}/send-reminder`, { method: "POST" });
      toast.success("Checkup reminder sent on WhatsApp");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setReminding(false);
    }
  }

  async function startDelete() {
    try {
      const info = await api<{ prescriptionCount: number }>(`/api/customers/${id}/delete-preview`);
      setRxCount(info.prescriptionCount);
      setDeleting(true);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function confirmDelete() {
    setBusy(true);
    try {
      await api(customerDeleteUrl(Number(id)), { method: "DELETE" });
      toast.success("Customer deleted");
      router.push("/customers");
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  }

  const overdue = !!customer.reminder?.nextDate && new Date(customer.reminder.nextDate).getTime() < Date.now();
  const totalSpent = customer.bills.reduce((s, b) => s + b.total, 0);
  const totalDue = customer.bills.reduce((s, b) => s + b.amountDue, 0);

  return (
    <>
      <PageHeader title={customer.name}>
        <Link href="/customers" className="btn-secondary">← Back</Link>
        {canEdit && <button className="btn-secondary" onClick={() => setEditing(true)}>✏️ Edit</button>}
        {canEdit && customer.lastVisit && (
          <button className="btn bg-green-600 text-white hover:bg-green-700" disabled={reminding} onClick={sendReminder}>
            {reminding ? "Sending…" : "📩 Send Checkup Reminder Now"}
          </button>
        )}
        {canDelete && (
          <button className="btn-secondary border-red-300 text-red-600 hover:bg-red-50" onClick={startDelete}>🗑️ Delete</button>
        )}
        <Link href={`/billing/new?customerId=${customer.id}`} className="btn-primary">+ New Bill</Link>
      </PageHeader>

      <div className="card mb-4 grid gap-3 p-4 text-sm sm:grid-cols-2">
        <Info label="Mobile" value={<a href={`tel:${customer.mobile}`} className="text-indigo-600">{customer.mobile}</a>} />
        {!!customer.sameNumber?.length && (
          <Info
            label="Also on this number"
            value={
              <span className="flex flex-wrap gap-x-2 gap-y-1">
                {customer.sameNumber.map((o) => (
                  <Link key={o.id} href={`/customers/${o.id}`} className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 hover:bg-amber-100">{o.name}</Link>
                ))}
              </span>
            }
          />
        )}
        <Info label="Customer since" value={formatDate(customer.createdAt)} />
        <Info label="Date of birth" value={customer.dob ? formatDate(customer.dob) : "—"} />
        <Info label="Gender" value={customer.gender || "—"} />
        <Info label="Address" value={customer.address || "—"} />
        <Info label="Notes" value={customer.notes || "—"} />
        <Info label="Total purchases" value={`${customer.bills.length} bills · ${formatMoney(totalSpent)}`} />
        <Info label="Last Visit" value={customer.lastVisit ? formatDate(customer.lastVisit) : "—"} />
        <Info
          label="Next Reminder"
          value={
            customer.reminder?.nextDate ? (
              <span className={overdue ? "font-semibold text-orange-600" : ""}>
                {formatDate(customer.reminder.nextDate)}
                {overdue && <span className="block text-xs">Overdue for annual checkup</span>}
              </span>
            ) : (
              "—"
            )
          }
        />
        {customer.lastReminderSentAt && <Info label="Last reminder sent" value={formatDate(customer.lastReminderSentAt)} />}
        {totalDue > 0 && <Info label="Outstanding due" value={<b className="text-red-600">{formatMoney(totalDue)}</b>} />}
      </div>

      <div className="mb-3 flex gap-1 rounded-lg bg-gray-200 p-1">
        {([
          ["history", `Bills (${customer.bills.length})`],
          ["rx", `Prescription History (${customer.prescriptions.length})`],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`min-h-[40px] flex-1 rounded-md px-2 text-sm font-medium ${tab === key ? "bg-white shadow text-indigo-700" : "text-gray-600"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "history" ? (
        customer.bills.length === 0 ? (
          <div className="card">
            <EmptyState icon="🧾" title="No purchases yet" action={<Link href={`/billing/new?customerId=${customer.id}`} className="btn-primary">Create a bill</Link>} />
          </div>
        ) : (
          <ul className="card divide-y divide-gray-100">
            {customer.bills.map((b) => (
              <li key={b.id} className="px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={`/billing/${b.id}`} className="font-medium text-indigo-700 hover:underline">{b.billNo}</Link>
                    <p className="text-xs text-gray-500">{formatDate(b.date)}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <PaymentStatusBadge status={b.paymentStatus} />
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${isOrderStatus(b.orderStatus) ? STATUS_STYLES[b.orderStatus] : ""}`}>
                        {statusLabel(b.orderStatus)}
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold">{formatMoney(b.total)}</p>
                    {b.amountDue > 0 && <p className="text-xs font-semibold text-red-600">Due {formatMoney(b.amountDue)}</p>}
                    <div className="mt-1.5 flex justify-end gap-3 text-sm font-medium text-indigo-600">
                      <Link href={`/billing/${b.id}`} className="hover:underline">View</Link>
                      {b.prescriptions && b.prescriptions.length > 0 && (
                        <Link href={`/prescriptions/${b.prescriptions[0].id}`} className="hover:underline">View Prescription</Link>
                      )}
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )
      ) : customer.prescriptions.length === 0 ? (
        <div className="card">
          <EmptyState icon="👁️" title="No prescriptions saved" action={<Link href={`/prescriptions/new?customerId=${customer.id}`} className="btn-primary">New prescription</Link>} />
        </div>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap gap-2">
            <Link href={`/prescriptions/new?customerId=${customer.id}`} className="btn-secondary">+ New prescription</Link>
            {customer.prescriptions.length >= 2 && (
              <button className="btn-primary" onClick={() => setComparing(true)}>📈 Compare Power Change</button>
            )}
          </div>

          {/* Mobile cards */}
          <ul className="space-y-2 md:hidden">
            {customer.prescriptions.map((p) => (
              <li key={p.id} className="card p-4">
                <p className="font-medium">{formatDate(p.date)}</p>
                <p className="mt-1 text-xs text-gray-700"><b>OD</b> {eyeSummary(p.odSph, p.odCyl, p.odAxis)}</p>
                <p className="text-xs text-gray-700"><b>OS</b> {eyeSummary(p.osSph, p.osCyl, p.osAxis)}</p>
                <p className="mt-1 text-xs text-gray-500">PD {p.pdFar ?? p.pd ?? "—"}{p.lensType ? ` · ${p.lensType}${p.lensCoating ? ` - ${p.lensCoating}` : ""}` : ""}</p>
                {p.linkedBill && <Link href={`/billing/${p.linkedBill.id}`} className="mt-1 inline-block text-xs font-medium text-indigo-600 hover:underline">Bill {p.linkedBill.billNo}</Link>}
                <RxActions id={p.id} className="mt-2" />
              </li>
            ))}
          </ul>

          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full" aria-label="Prescription history">
              <thead className="border-b border-gray-200 bg-gray-50">
                <tr><th className="th">Date</th><th className="th">OD (SPH / CYL / AXIS)</th><th className="th">OS (SPH / CYL / AXIS)</th><th className="th">PD</th><th className="th">Lens</th><th className="th text-right">Actions</th></tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {customer.prescriptions.map((p) => (
                  <tr key={p.id} className="hover:bg-gray-50">
                    <td className="td whitespace-nowrap font-medium">{formatDate(p.date)}{p.linkedBill && <Link href={`/billing/${p.linkedBill.id}`} className="block text-xs font-normal text-indigo-600 hover:underline">Bill {p.linkedBill.billNo}</Link>}</td>
                    <td className="td whitespace-nowrap text-xs tabular-nums">{triple(p.odSph, p.odCyl, p.odAxis)}</td>
                    <td className="td whitespace-nowrap text-xs tabular-nums">{triple(p.osSph, p.osCyl, p.osAxis)}</td>
                    <td className="td whitespace-nowrap text-xs">{p.pdFar ?? p.pd ?? "—"}{p.pdNear ? ` / ${p.pdNear}` : ""}</td>
                    <td className="td text-xs">{p.lensType ? <>{p.lensType}{p.lensCoating && <span className="block text-gray-500">{p.lensCoating}</span>}</> : "—"}</td>
                    <td className="td"><RxActions id={p.id} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {comparing && customer.prescriptions.length >= 2 && (
        <RxCompareModal latest={customer.prescriptions[0]} previous={customer.prescriptions[1]} onClose={() => setComparing(false)} />
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete customer?"
          message={customerDeleteMessage(customer.name, rxCount)}
          busy={busy}
          onConfirm={confirmDelete}
          onCancel={() => setDeleting(false)}
        />
      )}

      {editing && (
        <CustomerFormModal
          customer={customer}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            load();
          }}
        />
      )}
    </>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-0.5 whitespace-pre-line text-gray-900">{value}</p>
    </div>
  );
}

/** "-2.00 / -0.50 / 90" */
const triple = (sph?: string | null, cyl?: string | null, axis?: string | null) => (sph || cyl || axis ? [sph, cyl, axis].map((x) => x || "—").join(" / ") : "—");

function RxActions({ id, className = "" }: { id: number; className?: string }) {
  return (
    <div className={`flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-sm font-medium ${className}`}>
      <Link href={`/prescriptions/${id}`} className="text-indigo-600 hover:underline">View</Link>
      <Link href={`/prescriptions/${id}?print=1`} target="_blank" className="text-indigo-600 hover:underline">Print</Link>
      <Link href={`/prescriptions/${id}/edit`} className="text-indigo-600 hover:underline">Edit</Link>
    </div>
  );
}
