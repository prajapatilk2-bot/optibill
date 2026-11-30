"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import type { Customer } from "@/lib/types";
import { Modal } from "@/components/ui";
import { useToast } from "@/components/Toast";

/** Add / edit customer modal. Calls onSaved with the saved customer. */
export default function CustomerFormModal({
  customer,
  initial,
  onClose,
  onSaved,
}: {
  customer?: Customer;
  initial?: { name?: string; mobile?: string };
  onClose: () => void;
  onSaved: (c: Customer) => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState({
    name: customer?.name ?? initial?.name ?? "",
    mobile: customer?.mobile ?? initial?.mobile ?? "",
    dob: customer?.dob ?? "",
    gender: customer?.gender ?? "",
    address: customer?.address ?? "",
    notes: customer?.notes ?? "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.mobile.trim()) return setError("Name and mobile are required");
    setBusy(true);
    setError("");
    try {
      const saved = customer
        ? await api<Customer>(`/api/customers/${customer.id}`, { method: "PUT", json: form })
        : await api<Customer>("/api/customers", { method: "POST", json: form });
      toast.success(customer ? "Customer updated" : "Customer added");
      onSaved(saved);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={customer ? "Edit Customer" : "Add Customer"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className="label" htmlFor="c-name">Name *</label>
          <input id="c-name" className="input" value={form.name} onChange={set("name")} autoFocus />
        </div>
        <div>
          <label className="label" htmlFor="c-mobile">Mobile *</label>
          <input id="c-mobile" className="input" type="tel" inputMode="tel" value={form.mobile} onChange={set("mobile")} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="c-dob">Date of birth</label>
            <input id="c-dob" className="input" type="date" value={form.dob} onChange={set("dob")} />
          </div>
          <div>
            <label className="label" htmlFor="c-gender">Gender</label>
            <select id="c-gender" className="input" value={form.gender} onChange={set("gender")}>
              <option value="">—</option>
              <option>Male</option>
              <option>Female</option>
              <option>Other</option>
            </select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="c-address">Address</label>
          <textarea id="c-address" className="input" rows={2} value={form.address} onChange={set("address")} />
        </div>
        <div>
          <label className="label" htmlFor="c-notes">Notes</label>
          <textarea id="c-notes" className="input" rows={2} value={form.notes} onChange={set("notes")} />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
