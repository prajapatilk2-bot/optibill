"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { todayStr } from "@/lib/format";
import type { Customer, Prescription } from "@/lib/types";
import CustomerPicker from "@/components/CustomerPicker";
import { useToast } from "@/components/Toast";

type Form = Record<"odSph" | "odCyl" | "odAxis" | "osSph" | "osCyl" | "osAxis" | "add" | "pd" | "remarks", string>;

const blank: Form = { odSph: "", odCyl: "", odAxis: "", osSph: "", osCyl: "", osAxis: "", add: "", pd: "", remarks: "" };

/** New / edit prescription form. Pass `existing` to edit. */
export default function PrescriptionForm({ existing }: { existing?: Prescription }) {
  const router = useRouter();
  const toast = useToast();
  const params = useSearchParams();

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [manual, setManual] = useState({ name: existing && !existing.customerId ? existing.name : "", mobile: existing && !existing.customerId ? existing.mobile ?? "" : "" });
  const [date, setDate] = useState(existing?.date ?? todayStr());
  const [f, setF] = useState<Form>(
    existing
      ? {
          odSph: existing.odSph ?? "", odCyl: existing.odCyl ?? "", odAxis: existing.odAxis ?? "",
          osSph: existing.osSph ?? "", osCyl: existing.osCyl ?? "", osAxis: existing.osAxis ?? "",
          add: existing.add ?? "", pd: existing.pd ?? "", remarks: existing.remarks ?? "",
        }
      : blank
  );
  const [saving, setSaving] = useState(false);

  // Linked customer when editing, or ?customerId= when arriving from a customer page
  const linkedId = existing?.customerId ?? (params.get("customerId") ? Number(params.get("customerId")) : null);
  useEffect(() => {
    if (!linkedId) return;
    api<Customer>(`/api/customers/${linkedId}`).then(setCustomer).catch(() => {});
  }, [linkedId]);

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!customer && !manual.name.trim()) return toast.error("Select a customer or enter a name");
    setSaving(true);
    try {
      const payload = { ...f, date, customerId: customer?.id ?? null, name: manual.name, mobile: manual.mobile };
      const saved = existing
        ? await api<Prescription>(`/api/prescriptions/${existing.id}`, { method: "PUT", json: payload })
        : await api<Prescription>("/api/prescriptions", { method: "POST", json: payload });
      toast.success("Prescription saved");
      router.push(`/prescriptions/${saved.id}`);
    } catch (err) {
      toast.error((err as Error).message);
      setSaving(false);
    }
  }

  const eye = (label: string, p: "od" | "os") => (
    <fieldset className="rounded-lg border border-gray-200 bg-gray-50 p-3">
      <legend className="px-1 text-sm font-semibold text-gray-700">{label}</legend>
      <div className="grid grid-cols-3 gap-2">
        {(["Sph", "Cyl", "Axis"] as const).map((k) => {
          const key = `${p}${k}` as keyof Form;
          return (
            <div key={k}>
              <label className="label text-xs uppercase" htmlFor={key}>{k}</label>
              <input id={key} className="input" inputMode="text" value={f[key]} onChange={set(key)} placeholder={k === "Axis" ? "0-180" : "±0.00"} />
            </div>
          );
        })}
      </div>
    </fieldset>
  );

  return (
    <form onSubmit={submit} className="space-y-4">
      <section className="card p-4">
        <h2 className="mb-3 font-semibold text-gray-800">Customer</h2>
        <CustomerPicker selected={customer} onSelect={setCustomer} manual={manual} onManualChange={setManual} manualRequired />
      </section>

      <section className="card space-y-4 p-4">
        <div className="max-w-xs">
          <label className="label" htmlFor="rx-date">Date</label>
          <input id="rx-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        {eye("Right Eye (OD)", "od")}
        {eye("Left Eye (OS)", "os")}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="rx-add">ADD</label>
            <input id="rx-add" className="input" value={f.add} onChange={set("add")} placeholder="+0.00" />
          </div>
          <div>
            <label className="label" htmlFor="rx-pd">PD</label>
            <input id="rx-pd" className="input" value={f.pd} onChange={set("pd")} placeholder="mm" />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="rx-remarks">Remarks</label>
          <textarea id="rx-remarks" className="input" rows={3} value={f.remarks} onChange={set("remarks")} />
        </div>
      </section>

      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={() => router.back()}>Cancel</button>
        <button type="submit" className="btn-primary" disabled={saving}>{saving ? "Saving…" : "Save Prescription"}</button>
      </div>
    </form>
  );
}
