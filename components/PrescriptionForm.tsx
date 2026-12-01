"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, qs } from "@/lib/api";
import { todayStr } from "@/lib/format";
import { LENS_COATINGS, LENS_TYPES, RX_RULES, checkValue, type RxField } from "@/lib/rx";
import type { Bill, Customer, Prescription } from "@/lib/types";
import CustomerPicker from "@/components/CustomerPicker";
import { useToast } from "@/components/Toast";

type Eye = "od" | "os";
type Key = "odSph" | "odCyl" | "odAxis" | "odAdd" | "odVision" | "osSph" | "osCyl" | "osAxis" | "osAdd" | "osVision" | "pdFar" | "pdNear";
type Form = Record<Key, string> & { lensType: string; lensCoating: string; frameSize: string; doctorName: string; notes: string; billNo: string };

const blank: Form = {
  odSph: "", odCyl: "", odAxis: "", odAdd: "", odVision: "", osSph: "", osCyl: "", osAxis: "", osAdd: "", osVision: "", pdFar: "", pdNear: "",
  lensType: "", lensCoating: "", frameSize: "", doctorName: "", notes: "", billNo: "",
};

const COLUMNS = [
  { key: "Sph", label: "SPH", field: "sph" as RxField, hint: "−20 to +20, steps of 0.25" },
  { key: "Cyl", label: "CYL", field: "cyl" as RxField, hint: "−10 to +10, steps of 0.25" },
  { key: "Axis", label: "AXIS", field: "axis" as RxField, hint: "1 to 180 (needs CYL)" },
  { key: "Add", label: "ADD", field: "add" as RxField, hint: "0 to +4, steps of 0.25" },
  { key: "Vision", label: "VISION", field: null, hint: "e.g. 6/6" },
] as const;

/** A redirect target is only ever an address inside this app */
const safeReturn = (v: string | null) => (v && v.startsWith("/") && !v.startsWith("//") ? v : null);

/** New / edit prescription: an Rx-pad style grid (OD / OS × SPH CYL AXIS ADD VISION), PD, lens recommendation, notes. */
export default function PrescriptionForm({ existing }: { existing?: Prescription }) {
  const router = useRouter();
  const toast = useToast();
  const params = useSearchParams();
  const returnTo = safeReturn(params.get("returnTo"));

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [manual, setManual] = useState({ name: existing && !existing.customerId ? existing.name : "", mobile: existing && !existing.customerId ? existing.mobile ?? "" : "" });
  const [date, setDate] = useState(existing?.date ?? todayStr());
  const [f, setF] = useState<Form>(
    existing
      ? {
          odSph: existing.odSph ?? "", odCyl: existing.odCyl ?? "", odAxis: existing.odAxis ?? "", odAdd: existing.odAdd ?? existing.add ?? "", odVision: existing.odVision ?? "",
          osSph: existing.osSph ?? "", osCyl: existing.osCyl ?? "", osAxis: existing.osAxis ?? "", osAdd: existing.osAdd ?? existing.add ?? "", osVision: existing.osVision ?? "",
          pdFar: existing.pdFar ?? existing.pd ?? "", pdNear: existing.pdNear ?? "",
          lensType: existing.lensType ?? "", lensCoating: existing.lensCoating ?? "", frameSize: existing.frameSize ?? "", doctorName: existing.doctorName ?? "",
          notes: existing.remarks ?? "", billNo: existing.linkedBill?.billNo ?? "",
        }
      : blank
  );
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saving, setSaving] = useState(false);

  // Linked customer when editing, or ?customerId= when arriving from a customer page / the bill form
  const linkedId = existing?.customerId ?? (params.get("customerId") ? Number(params.get("customerId")) : null);
  useEffect(() => {
    if (!linkedId) return;
    api<Customer>(`/api/customers/${linkedId}`).then(setCustomer).catch(() => {});
  }, [linkedId]);

  // New prescription: the doctor from the latest one is a good guess
  useEffect(() => {
    if (existing) return;
    api<Prescription[]>(`/api/prescriptions${qs({ limit: "20" })}`)
      .then((l) => {
        const name = l.find((r) => r.doctorName)?.doctorName; // the most recent one that has a doctor
        if (name) setF((x) => (x.doctorName ? x : { ...x, doctorName: name }));
      })
      .catch(() => {});
  }, [existing]);

  const setText = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  function fieldOf(k: Key): RxField | null {
    if (k === "pdFar" || k === "pdNear") return k;
    const f2 = k.slice(2).toLowerCase();
    return f2 === "sph" || f2 === "cyl" || f2 === "axis" || f2 === "add" ? f2 : null;
  }

  /** Check one value when the user leaves the box: it is tidied up (-2 -> -2.00, 1.5 -> +1.50) or flagged */
  function tidy(k: Key) {
    const field = fieldOf(k);
    if (!field) return;
    const r = checkValue(field, f[k]);
    if ("error" in r) setErrors((e) => ({ ...e, [k]: r.error }));
    else {
      setErrors((e) => ({ ...e, [k]: undefined }));
      setF((x) => ({ ...x, [k]: r.value }));
    }
  }

  const onCyl = (eye: Eye, v: string) => setF((x) => ({ ...x, [`${eye}Cyl`]: v, ...(v.trim() === "" ? { [`${eye}Axis`]: "" } : {}) }));

  // ---- link to a bill (optional): the bill number is looked up so you can see whose bill it is
  const [billInfo, setBillInfo] = useState<{ state: "idle" | "checking" | "found" | "missing"; bill?: Bill }>({ state: "idle" });
  const billTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const no = f.billNo.trim();
    if (!no) return setBillInfo({ state: "idle" });
    setBillInfo({ state: "checking" });
    if (billTimer.current) clearTimeout(billTimer.current);
    let cancelled = false;
    billTimer.current = setTimeout(async () => {
      try {
        const list = (await api<{ bills: Bill[] }>(`/api/bills${qs({ search: no, limit: "20" })}`)).bills;
        const hit = list.find((b) => b.billNo.toLowerCase() === no.toLowerCase());
        if (!cancelled) setBillInfo(hit ? { state: "found", bill: hit } : { state: "missing" });
      } catch {
        if (!cancelled) setBillInfo({ state: "missing" });
      }
    }, 400);
    return () => {
      cancelled = true;
    };
  }, [f.billNo]);

  const personName = (customer?.name ?? manual.name).trim().toLowerCase();
  const billCustomerMismatch =
    billInfo.state === "found" && !!billInfo.bill && ((customer && billInfo.bill.customerId && billInfo.bill.customerId !== customer.id) || (!customer && !!personName && !!billInfo.bill.customerName && billInfo.bill.customerName.trim().toLowerCase() !== personName));

  async function save(thenPrint: boolean) {
    if (!customer && !manual.name.trim()) return toast.error("Select a customer or enter a name");
    // check every optical value once more
    const nextErrors: Partial<Record<Key, string>> = {};
    const cleaned: Partial<Record<Key, string>> = {};
    for (const k of Object.keys(f) as (keyof Form)[]) {
      const field = fieldOf(k as Key);
      if (!field) continue;
      const r = checkValue(field, f[k as Key]);
      if ("error" in r) nextErrors[k as Key] = r.error;
      else cleaned[k as Key] = r.value;
    }
    setErrors(nextErrors);
    const firstError = Object.values(nextErrors).find(Boolean);
    if (firstError) return toast.error(firstError);
    if (f.billNo.trim() && billInfo.state === "missing") return toast.error(`Bill ${f.billNo.trim()} was not found`);
    setSaving(true);
    try {
      const payload = { ...f, ...cleaned, date, customerId: customer?.id ?? null, name: manual.name, mobile: manual.mobile };
      const saved = existing
        ? await api<Prescription>(`/api/prescriptions/${existing.id}`, { method: "PUT", json: payload })
        : await api<Prescription>("/api/prescriptions", { method: "POST", json: payload });
      toast.success("Prescription saved");
      router.push(thenPrint ? `/prescriptions/${saved.id}?print=1` : returnTo ?? `/prescriptions/${saved.id}`);
    } catch (err) {
      toast.error((err as Error).message);
      setSaving(false);
    }
  }

  const cell = (eye: Eye, c: (typeof COLUMNS)[number]) => {
    const k = `${eye}${c.key}` as Key;
    const disabled = c.key === "Axis" && f[`${eye}Cyl`].trim() === "";
    return (
      <td key={c.key} className="p-1.5 align-top">
        <input
          className={`input-sm text-center ${errors[k] ? "border-red-400 bg-red-50" : ""} ${disabled ? "cursor-not-allowed bg-gray-100" : ""}`}
          type="text"
          inputMode={c.key === "Vision" ? "text" : c.key === "Axis" ? "numeric" : "decimal"}
          autoComplete="off"
          value={f[k]}
          disabled={disabled}
          placeholder={c.key === "Vision" ? "6/6" : c.key === "Axis" ? "1-180" : c.key === "Add" ? "+0.00" : "0.00"}
          maxLength={c.key === "Vision" ? 12 : 8}
          title={disabled ? "Enter a CYL first" : c.hint}
          aria-label={`${eye === "od" ? "OD right eye" : "OS left eye"} ${c.label}`}
          aria-invalid={!!errors[k]}
          onChange={(e) => (c.key === "Cyl" ? onCyl(eye, e.target.value) : setF((x) => ({ ...x, [k]: e.target.value })))}
          onBlur={() => tidy(k)}
        />
        {errors[k] && <p role="alert" className="mt-0.5 text-[11px] leading-tight text-red-600">{errors[k]}</p>}
      </td>
    );
  };

  const pdInput = (k: "pdFar" | "pdNear", label: string, placeholder: string) => (
    <div>
      <label className="label" htmlFor={`rx-${k}`}>{label}</label>
      <div className="relative">
        <input id={`rx-${k}`} className={`input pr-10 text-right ${errors[k] ? "border-red-400 bg-red-50" : ""}`} type="text" inputMode="decimal" value={f[k]} placeholder={placeholder} aria-invalid={!!errors[k]} onChange={setText(k)} onBlur={() => tidy(k)} />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-gray-400">mm</span>
      </div>
      {errors[k] && <p role="alert" className="mt-0.5 text-xs text-red-600">{errors[k]}</p>}
    </div>
  );

  return (
    <form onSubmit={(e) => { e.preventDefault(); save(false); }} className="space-y-4">
      <section className="card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-gray-800">Customer</h2>
          {!customer && <Link href="/customers" className="text-sm font-medium text-indigo-600 hover:underline">Not found? + New Customer</Link>}
        </div>
        <CustomerPicker selected={customer} onSelect={setCustomer} manual={manual} onManualChange={setManual} manualRequired />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="rx-date">Exam Date</label>
            <input id="rx-date" type="date" className="input" value={date} max={todayStr()} onChange={(e) => setDate(e.target.value)} required />
          </div>
          <div>
            <label className="label" htmlFor="rx-doctor">Doctor / Optometrist</label>
            <input id="rx-doctor" className="input" value={f.doctorName} onChange={setText("doctorName")} maxLength={80} placeholder="Name" />
          </div>
        </div>
      </section>

      <section className="card p-4">
        <h2 className="mb-3 font-semibold text-gray-800">Prescription</h2>
        <div className="overflow-x-auto rounded-lg border border-gray-300 bg-amber-50/40">
          <table className="w-full min-w-[34rem] border-collapse text-center" aria-label="Prescription grid">
            <thead>
              <tr className="border-b border-gray-300 bg-gray-100 text-xs font-bold tracking-wide text-gray-700">
                <th className="w-24 p-2" />
                {COLUMNS.map((c) => <th key={c.key} className="p-2">{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {(["od", "os"] as const).map((eye) => (
                <tr key={eye} className="border-b border-gray-200 last:border-0">
                  <th scope="row" className="p-2 text-left text-sm font-bold text-gray-800">
                    {eye.toUpperCase()} <span className="font-normal text-gray-500">({eye === "od" ? "R" : "L"})</span>
                  </th>
                  {COLUMNS.map((c) => cell(eye, c))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-1 text-xs text-gray-500">SPH ±20 and CYL ±10 in steps of 0.25 · AXIS 1–180 (opens once CYL is filled) · ADD 0 to +4 · positive values get a + automatically.</p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {pdInput("pdFar", "Far PD", "e.g. 63")}
          {pdInput("pdNear", "Near PD (optional)", "e.g. 60")}
        </div>
        <p className="mt-1 text-xs text-gray-500">If it is a single PD, fill Far PD only.</p>
      </section>

      <section className="card space-y-3 p-4">
        <h2 className="font-semibold text-gray-800">Lens</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="rx-lens">Lens Type</label>
            <select id="rx-lens" className="input" value={f.lensType} onChange={setText("lensType")}>
              <option value="">—</option>
              {LENS_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="rx-coat">Coating</label>
            <select id="rx-coat" className="input" value={f.lensCoating} onChange={setText("lensCoating")}>
              <option value="">—</option>
              {LENS_COATINGS.map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="rx-frame">Frame Size</label>
            <input id="rx-frame" className="input" value={f.frameSize} onChange={setText("frameSize")} maxLength={30} placeholder="52-18-140 (optional)" />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="rx-notes">Notes</label>
          <textarea id="rx-notes" className="input" rows={3} maxLength={1000} value={f.notes} onChange={setText("notes")} />
        </div>
      </section>

      <section className="card p-4">
        <h2 className="mb-2 font-semibold text-gray-800">Link to Bill <span className="text-xs font-normal text-gray-500">(optional)</span></h2>
        <div className="max-w-xs">
          <label className="label" htmlFor="rx-bill">Bill number</label>
          <input id="rx-bill" className="input" value={f.billNo} onChange={setText("billNo")} placeholder="e.g. 20261201-0001" maxLength={30} autoComplete="off" />
        </div>
        {billInfo.state === "checking" && <p className="mt-1.5 text-xs text-gray-500">Looking up the bill…</p>}
        {billInfo.state === "missing" && <p className="mt-1.5 text-sm text-red-600">No bill with that number.</p>}
        {billInfo.state === "found" && billInfo.bill && (
          <p className={`mt-1.5 rounded-md px-3 py-1.5 text-sm ${billCustomerMismatch ? "bg-amber-50 text-amber-800" : "bg-green-50 text-green-800"}`}>
            {billCustomerMismatch ? "⚠️ " : "✓ "}Bill {billInfo.bill.billNo} is for <b>{billInfo.bill.customerName || "a walk-in customer"}</b>
            {billCustomerMismatch ? " — a different customer than this prescription." : " — matches this customer."}
          </p>
        )}
      </section>

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={() => (returnTo ? router.push(returnTo) : router.back())}>Cancel</button>
        <button type="button" className="btn-secondary" disabled={saving} onClick={() => save(true)}>Save &amp; Print</button>
        <button type="submit" className="btn-primary" disabled={saving}>{saving ? "Saving…" : "Save Prescription"}</button>
      </div>
    </form>
  );
}
