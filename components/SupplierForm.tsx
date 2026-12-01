"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { GSTIN_RE, type SupplierRow } from "@/lib/purchaseTypes";
import { PageHeader } from "@/components/ui";
import { useToast } from "@/components/Toast";

/** Add / edit a supplier (pass `supplier` to edit). */
export default function SupplierForm({ supplier }: { supplier?: SupplierRow }) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState({
    name: supplier?.name ?? "", phone: supplier?.phone ?? "", email: supplier?.email ?? "", gstin: supplier?.gstin ?? "",
    address: supplier?.address ?? "", city: supplier?.city ?? "", state: supplier?.state ?? "",
    bankName: supplier?.bankName ?? "", bankAccount: supplier?.bankAccount ?? "", bankIFSC: supplier?.bankIFSC ?? "", notes: supplier?.notes ?? "",
  });
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const gstin = f.gstin.trim().toUpperCase();
  const gstinBad = gstin !== "" && !GSTIN_RE.test(gstin);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) return toast.error("Name is required");
    if (gstinBad) return toast.error("GSTIN must be 15 letters / digits");
    setSaving(true);
    try {
      const saved = await api<SupplierRow>(supplier ? `/api/suppliers/${supplier.id}` : "/api/suppliers", { method: supplier ? "PUT" : "POST", json: f });
      toast.success(supplier ? "Supplier updated" : "Supplier added");
      router.push(`/suppliers/${saved.id}`);
    } catch (err) {
      toast.error((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader title={supplier ? `Edit ${supplier.name}` : "Add Supplier"}>
        <Link href={supplier ? `/suppliers/${supplier.id}` : "/suppliers"} className="btn-secondary">← Back</Link>
      </PageHeader>
      <form onSubmit={submit} className="max-w-2xl space-y-4">
        <section className="card space-y-3 p-4 sm:p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><label className="label" htmlFor="s-name">Name *</label><input id="s-name" className="input" value={f.name} onChange={set("name")} maxLength={100} autoFocus /></div>
            <div><label className="label" htmlFor="s-phone">Phone</label><input id="s-phone" className="input" type="tel" value={f.phone} onChange={set("phone")} /></div>
            <div><label className="label" htmlFor="s-email">Email</label><input id="s-email" className="input" type="email" value={f.email} onChange={set("email")} /></div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="s-gstin">GSTIN</label>
              <input id="s-gstin" className={`input uppercase ${gstinBad ? "border-red-400" : ""}`} value={f.gstin} onChange={set("gstin")} maxLength={15} placeholder="29ABCDE1234F1Z5" aria-invalid={gstinBad} />
              {gstinBad && <p role="alert" className="mt-1 text-xs text-red-600">GSTIN must be exactly 15 letters / digits ({gstin.length} entered).</p>}
            </div>
            <div className="sm:col-span-2"><label className="label" htmlFor="s-addr">Address</label><textarea id="s-addr" className="input" rows={2} value={f.address} onChange={set("address")} maxLength={500} /></div>
            <div><label className="label" htmlFor="s-city">City</label><input id="s-city" className="input" value={f.city} onChange={set("city")} maxLength={60} /></div>
            <div><label className="label" htmlFor="s-state">State</label><input id="s-state" className="input" value={f.state} onChange={set("state")} maxLength={60} /></div>
          </div>
        </section>
        <section className="card space-y-3 p-4 sm:p-5">
          <h2 className="font-semibold text-gray-900">Bank details <span className="text-xs font-normal text-gray-500">(optional)</span></h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label className="label" htmlFor="s-bank">Bank Name</label><input id="s-bank" className="input" value={f.bankName} onChange={set("bankName")} maxLength={80} /></div>
            <div><label className="label" htmlFor="s-acc">Account Number</label><input id="s-acc" className="input" inputMode="numeric" value={f.bankAccount} onChange={set("bankAccount")} maxLength={40} /></div>
            <div><label className="label" htmlFor="s-ifsc">IFSC Code</label><input id="s-ifsc" className="input uppercase" value={f.bankIFSC} onChange={set("bankIFSC")} maxLength={20} /></div>
          </div>
        </section>
        <section className="card p-4 sm:p-5">
          <label className="label" htmlFor="s-notes">Notes</label>
          <textarea id="s-notes" className="input" rows={3} value={f.notes} onChange={set("notes")} maxLength={1000} />
        </section>
        <div className="flex justify-end gap-2">
          <Link href={supplier ? `/suppliers/${supplier.id}` : "/suppliers"} className="btn-secondary">Cancel</Link>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? "Saving…" : supplier ? "Save changes" : "Add supplier"}</button>
        </div>
      </form>
    </>
  );
}
