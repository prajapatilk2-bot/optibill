"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import { useDebounce } from "@/hooks/useDebounce";
import { formatDate } from "@/lib/format";
import type { Customer } from "@/lib/types";
import CustomerFormModal from "@/components/CustomerForm";
import ExportCsvButton from "@/components/ExportCsvButton";
import { restoreIds, withoutIds } from "@/lib/optimistic";
import { CUSTOMER_COLUMNS, customerRows, downloadCsv } from "@/lib/csvExport";
import { customerDeleteMessage, customerDeleteUrl } from "@/lib/customerDelete";
import { ConfirmDialog, EmptyState, PageHeader, SearchInput, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/SessionContext";
import { canEditRecords, canSeeFinance } from "@/lib/roles";

export default function CustomersPage() {
  const toast = useToast();
  const role = useUser().role;
  const showBranch = canSeeFinance(role);
  const canEdit = canEditRecords(role); // Edit / Delete: Super Admin and Manager only
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300); // the list follows the box 300 ms after typing stops
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [deleting, setDeleting] = useState<{ customer: Customer; prescriptionCount: number } | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    // Debounce typing; ignore stale responses.
    let cancelled = false;
    (async () => {
      try {
        const data = await api<Customer[]>(`/api/customers${qs({ search: debouncedSearch })}`);
        if (!cancelled) setCustomers(data);
      } catch (e) {
        if (!cancelled) {
          toast.error((e as Error).message);
          setCustomers([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, reload, toast]);

  // Ask the server how many prescriptions go with the customer, then show the confirmation.
  async function startDelete(c: Customer) {
    try {
      const info = await api<{ prescriptionCount: number }>(`/api/customers/${c.id}/delete-preview`);
      setDeleting({ customer: c, prescriptionCount: info.prescriptionCount });
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  // Optimistic: the customer leaves the list at once; if the server refuses, they come back with an error message.
  function confirmDelete() {
    if (!deleting) return;
    const { customer } = deleting;
    const before = customers ?? [];
    setCustomers((list) => (list ? withoutIds(list, [customer.id]) : list));
    setDeleting(null);
    toast.success(`${customer.name} deleted`);
    api(customerDeleteUrl(customer.id), { method: "DELETE" }).catch((e) => {
      setCustomers((list) => (list ? restoreIds(list, before, [customer.id]) : before));
      toast.error(`${customer.name} was not deleted: ${(e as Error).message}`);
    });
  }

  return (
    <>
      <PageHeader title="Customers">
        <ExportCsvButton
          onExport={async () => {
            // the same search as the list, plus each customer's bill count and total spent
            const rows = await api<Customer[]>(`/api/customers${qs({ search, withStats: "true" })}`);
            downloadCsv("customers", customerRows(rows), [...CUSTOMER_COLUMNS]);
          }}
        />
        <button className="btn-primary" onClick={() => setAdding(true)}>
          + Add Customer
        </button>
      </PageHeader>

      <div className="mb-4">
        <SearchInput value={search} onChange={setSearch} placeholder="Search by name or mobile" />
      </div>

      {customers === null ? (
        <Spinner />
      ) : customers.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="👤"
            title={search ? "No customers found" : "No customers yet"}
            hint={search ? "Try a different name or number." : "Add your first customer to track purchases and prescriptions."}
            action={!search && <button className="btn-primary" onClick={() => setAdding(true)}>+ Add Customer</button>}
          />
        </div>
      ) : (
        <>
          {/* Mobile cards */}
          <ul className="space-y-2 md:hidden">
            {customers.map((c) => (
              <li key={c.id} className="card p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{c.name}</p>
                    <a href={`tel:${c.mobile}`} className="text-sm text-indigo-600">{c.mobile}</a>{c.gender && <span className="ml-2 text-xs text-gray-500">{c.gender}</span>}
                    <p className="mt-0.5 text-xs text-gray-500">Added {formatDate(c.createdAt)}{showBranch ? ` · ${c.subStore?.name ?? "Main"}` : ""}</p>
                  </div>
                  <Link href={`/customers/${c.id}`} className="btn-secondary shrink-0">
                    View
                  </Link>
                </div>
                {canEdit && (
                  <div className="mt-3 flex gap-2">
                    <button className="btn-secondary min-h-[40px] flex-1 text-sm" onClick={() => setEditing(c)}>✏️ Edit</button>
                    <button className="btn-secondary min-h-[40px] flex-1 border-red-300 text-sm text-red-600 hover:bg-red-50" onClick={() => startDelete(c)}>🗑️ Delete</button>
                  </div>
                )}
              </li>
            ))}
          </ul>

          {/* Desktop table */}
          <div className="card hidden overflow-hidden md:block">
            <table className="w-full">
              <thead className="border-b border-gray-200 bg-gray-50">
                <tr>
                  <th className="th">Name</th>
                  <th className="th">Mobile</th>
                  <th className="th">Gender</th>
                  <th className="th">Created</th>
                  {showBranch && <th className="th">Branch</th>}
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-gray-50">
                    <td className="td font-medium text-gray-900">{c.name}</td>
                    <td className="td">{c.mobile}</td>
                    <td className="td">{c.gender || <span className="text-gray-400">—</span>}</td>
                    <td className="td">{formatDate(c.createdAt)}</td>
                    {showBranch && <td className="td">{c.subStore?.name ?? <span className="text-gray-400">Main</span>}</td>}
                    <td className="td text-right">
                      <Link href={`/customers/${c.id}`} className="font-medium text-indigo-600 hover:underline">
                        View
                      </Link>
                      <Link href={`/billing/new?customerId=${c.id}`} className="ml-4 font-medium text-indigo-600 hover:underline">
                        New Bill
                      </Link>
                      {canEdit && (
                        <>
                          <button className="ml-4 font-medium text-indigo-600 hover:underline" onClick={() => setEditing(c)}>Edit</button>
                          <button className="ml-4 font-medium text-red-600 hover:underline" onClick={() => startDelete(c)}>Delete</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {editing && (
        <CustomerFormModal
          customer={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setReload((n) => n + 1);
          }}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete customer?"
          message={customerDeleteMessage(deleting.customer.name, deleting.prescriptionCount)}
          onConfirm={confirmDelete}
          onCancel={() => setDeleting(null)}
        />
      )}

      {adding && (
        <CustomerFormModal
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            setReload((n) => n + 1);
          }}
        />
      )}
    </>
  );
}
