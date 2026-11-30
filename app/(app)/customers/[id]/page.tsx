"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { eyeSummary, formatDate, formatMoney } from "@/lib/format";
import type { Bill, Customer, Prescription } from "@/lib/types";
import CustomerFormModal from "@/components/CustomerForm";
import { ConfirmDialog, EmptyState, PageHeader, PaymentStatusBadge, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/SessionContext";
import { canEditRecords } from "@/lib/roles";
import { STATUS_STYLES, isOrderStatus, statusLabel } from "@/lib/orderStatus";

type Detail = Customer & { bills: Bill[]; prescriptions: Prescription[] };

export default function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const canEdit = canEditRecords(useUser().role); // Edit / Delete: Super Admin and Manager only
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [customer, setCustomer] = useState<Detail | null>(null);
  const [missing, setMissing] = useState(false);
  const [tab, setTab] = useState<"history" | "rx">("history");
  const [editing, setEditing] = useState(false);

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

  async function confirmDelete() {
    setBusy(true);
    try {
      await api(`/api/customers/${id}`, { method: "DELETE" });
      toast.success("Customer deleted");
      router.push("/customers");
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  }

  const totalSpent = customer.bills.reduce((s, b) => s + b.total, 0);
  const totalDue = customer.bills.reduce((s, b) => s + b.amountDue, 0);

  return (
    <>
      <PageHeader title={customer.name}>
        <Link href="/customers" className="btn-secondary">← Back</Link>
        {canEdit && <button className="btn-secondary" onClick={() => setEditing(true)}>✏️ Edit</button>}
        {canEdit && (
          <button className="btn-secondary border-red-300 text-red-600 hover:bg-red-50" onClick={() => setDeleting(true)}>🗑️ Delete</button>
        )}
        <Link href={`/billing/new?customerId=${customer.id}`} className="btn-primary">+ New Bill</Link>
      </PageHeader>

      <div className="card mb-4 grid gap-3 p-4 text-sm sm:grid-cols-2">
        <Info label="Mobile" value={<a href={`tel:${customer.mobile}`} className="text-indigo-600">{customer.mobile}</a>} />
        <Info label="Customer since" value={formatDate(customer.createdAt)} />
        <Info label="Date of birth" value={customer.dob ? formatDate(customer.dob) : "—"} />
        <Info label="Gender" value={customer.gender || "—"} />
        <Info label="Address" value={customer.address || "—"} />
        <Info label="Notes" value={customer.notes || "—"} />
        <Info label="Total purchases" value={`${customer.bills.length} bills · ${formatMoney(totalSpent)}`} />
        {totalDue > 0 && <Info label="Outstanding due" value={<b className="text-red-600">{formatMoney(totalDue)}</b>} />}
      </div>

      <div className="mb-3 flex gap-1 rounded-lg bg-gray-200 p-1">
        {([
          ["history", `Bills (${customer.bills.length})`],
          ["rx", `Prescriptions (${customer.prescriptions.length})`],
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
          <ul className="card divide-y divide-gray-100">
            {customer.prescriptions.map((p) => (
              <li key={p.id} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-medium">{formatDate(p.date)}</p>
                  <p className="text-xs text-gray-600">OD: {eyeSummary(p.odSph, p.odCyl, p.odAxis)}</p>
                  <p className="text-xs text-gray-600">OS: {eyeSummary(p.osSph, p.osCyl, p.osAxis)}</p>
                  {p.linkedBill && (
                    <Link href={`/billing/${p.linkedBill.id}`} className="mt-1 inline-block text-xs font-medium text-indigo-600 hover:underline">
                      Bill {p.linkedBill.billNo}
                    </Link>
                  )}
                </div>
                <Link href={`/prescriptions/${p.id}`} className="shrink-0 text-sm font-medium text-indigo-600 hover:underline">View</Link>
              </li>
            ))}
          </ul>
          <Link href={`/prescriptions/new?customerId=${customer.id}`} className="btn-secondary mt-3">+ New prescription</Link>
        </>
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete customer?"
          message={`Delete ${customer.name}? Their bills will remain.`}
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
