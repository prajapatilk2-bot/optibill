"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, qs } from "@/lib/api";
import { useDebounce } from "@/hooks/useDebounce";
import { formatDate } from "@/lib/format";
import type { Customer } from "@/lib/types";
import CustomerFormModal from "@/components/CustomerForm";
import SameNumberTag from "@/components/SameNumberTag";
import { BulkBar, HeaderCheck, RowCheck, bulkDeleteRequest, useBulk } from "@/components/Bulk";
import ExportCsvButton from "@/components/ExportCsvButton";
import { restoreIds, withoutIds } from "@/lib/optimistic";
import { CUSTOMER_COLUMNS, customerRows, downloadCsv } from "@/lib/csvExport";
import { customerDeleteMessage, customerDeleteUrl } from "@/lib/customerDelete";
import { ConfirmDialog, EmptyState, PageHeader, SearchInput } from "@/components/ui";
import { RowsSkeleton } from "@/components/Skeleton";
import useSWR from "swr";
import { fresh } from "@/lib/swr";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/SessionContext";
import { hasPermission } from "@/lib/permissions";

export default function CustomersPage() {
  const toast = useToast();
  const me = useUser();
  const canEdit = hasPermission(me, "edit_customers");
  const canDelete = hasPermission(me, "delete_customers");
  const bulk = useBulk();
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300); // the list follows the box 300 ms after typing stops
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [deleting, setDeleting] = useState<{ customer: Customer; prescriptionCount: number } | null>(null);

  // Cached list (SWR): opening the page again shows the last result at once and refreshes it quietly.
  const key = `/api/customers${qs({ search: debouncedSearch })}`;
  const { data: customers, error, mutate } = useSWR<Customer[]>(key);
  useEffect(() => {
    if (error) toast.error((error as Error).message);
  }, [error, toast]);
  const reload = () => mutate(fresh<Customer[]>(key), { revalidate: false }); // after an add / edit: refetch past the HTTP cache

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
    mutate((list) => (list ? withoutIds(list, [customer.id]) : list), { revalidate: false });
    setDeleting(null);
    toast.success(`${customer.name} deleted`);
    api(customerDeleteUrl(customer.id), { method: "DELETE" }).catch((e) => {
      mutate((list) => (list ? restoreIds(list, before, [customer.id]) : before), { revalidate: false });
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

      {customers === undefined ? (
        <RowsSkeleton rows={8} cols={5} />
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
              <li key={c.id} className="card group p-4">
                {canDelete && <div className="mb-2"><RowCheck bulk={bulk} id={c.id} label={c.name} /></div>}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{c.name}</p>
                    <a href={`tel:${c.mobile}`} className="text-sm text-indigo-600">{c.mobile}</a>{!!c.sameNumber && <SameNumberTag others={c.sameNumber} />}{c.gender && <span className="ml-2 text-xs text-gray-500">{c.gender}</span>}
                    <p className="mt-0.5 text-xs text-gray-500">Added {formatDate(c.createdAt)}</p>
                  </div>
                  <Link href={`/customers/${c.id}`} className="btn-secondary shrink-0">
                    View
                  </Link>
                </div>
                {(canEdit || canDelete) && (
                  <div className="mt-3 flex gap-2">
                    {canEdit && <button className="btn-secondary min-h-[40px] flex-1 text-sm" onClick={() => setEditing(c)}>✏️ Edit</button>}
                    {canDelete && <button className="btn-secondary min-h-[40px] flex-1 border-red-300 text-sm text-red-600 hover:bg-red-50" onClick={() => startDelete(c)}>🗑️ Delete</button>}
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
                  {canDelete && <th className="th w-10"><HeaderCheck bulk={bulk} ids={(customers ?? []).map((c) => c.id)} /></th>}
                  <th className="th">Name</th>
                  <th className="th">Mobile</th>
                  <th className="th">Gender</th>
                  <th className="th">Created</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {customers.map((c) => (
                  <tr key={c.id} className={`group hover:bg-gray-50 ${bulk.has(c.id) ? "bg-indigo-50/50" : ""}`}>
                    {canDelete && <td className="td w-10"><RowCheck bulk={bulk} id={c.id} label={c.name} /></td>}
                    <td className="td font-medium text-gray-900">{c.name}</td>
                    <td className="td">{c.mobile}{!!c.sameNumber && <SameNumberTag others={c.sameNumber} />}</td>
                    <td className="td">{c.gender || <span className="text-gray-400">—</span>}</td>
                    <td className="td">{formatDate(c.createdAt)}</td>
                    <td className="td text-right">
                      <Link href={`/customers/${c.id}`} className="font-medium text-indigo-600 hover:underline">
                        View
                      </Link>
                      <Link href={`/billing/new?customerId=${c.id}`} className="ml-4 font-medium text-indigo-600 hover:underline">
                        New Bill
                      </Link>
                      {(canEdit || canDelete) && (
                        <>
                          {canEdit && <button className="ml-4 font-medium text-indigo-600 hover:underline" onClick={() => setEditing(c)}>Edit</button>}
                          {canDelete && <button className="ml-4 font-medium text-red-600 hover:underline" onClick={() => startDelete(c)}>Delete</button>}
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

      {canDelete && (
        <BulkBar
          bulk={bulk}
          noun="customer"
          note="Their prescriptions go with them; their bills stay."
          onDelete={async (ids) => {
            const r = await bulkDeleteRequest("/api/customers/bulk", ids, { deletePrescriptions: true });
            if (r.failed?.length) toast.error(`${r.failed.length} could not be deleted: ${r.failed[0].reason}`);
            if (r.deleted > 0) toast.success(`${r.deleted} deleted`);
            await reload();
          }}
        />
      )}

      {editing && (
        <CustomerFormModal
          customer={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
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
            reload();
          }}
        />
      )}
    </>
  );
}
