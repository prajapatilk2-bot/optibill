"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { DURATIONS, PLANS, PLAN_LABELS, TRIAL_DAYS, type Duration } from "@/lib/subscriptionDates";
import type { ClientRow } from "@/lib/clientTypes";
import { PageHeader } from "@/components/ui";
import { useToast } from "@/components/Toast";

const blank = {
  shopName: "", ownerName: "", ownerEmail: "", ownerPhone: "+91 ", plan: "BASIC", duration: "1y" as Duration, customDate: "", trial: false,
  deploymentUrl: "", notes: "",
  sShopName: "", sAddress: "", sGst: "", sUpiId: "", sUpiName: "", sWhatsapp: "",
};

function CopyRow({ label, value }: { label: string; value: string }) {
  const toast = useToast();
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <div className="mt-1 flex items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded bg-gray-100 px-2 py-1.5 text-sm">{value}</code>
        <button
          type="button"
          className="btn-secondary min-h-0 h-9 shrink-0 px-3 text-sm"
          onClick={() => navigator.clipboard.writeText(value).then(() => toast.success("Copied"), () => toast.error("Could not copy"))}
        >
          Copy
        </button>
      </div>
    </div>
  );
}

export default function NewClientPage() {
  const toast = useToast();
  const [f, setF] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<ClientRow | null>(null);
  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const c = await api<ClientRow>("/api/admin/clients", {
        method: "POST",
        json: {
          shopName: f.shopName, ownerName: f.ownerName, ownerEmail: f.ownerEmail, ownerPhone: f.ownerPhone, plan: f.plan,
          trial: f.trial, duration: f.duration, customDate: f.customDate, deploymentUrl: f.deploymentUrl, notes: f.notes,
          settings: { shopName: f.sShopName, address: f.sAddress, gstNumber: f.sGst, upiId: f.sUpiId, upiName: f.sUpiName, phone: f.sWhatsapp },
        },
      });
      setCreated(c);
      toast.success("Client created");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (created) {
    return (
      <>
        <PageHeader title="Client created" />
        <div className="card max-w-2xl space-y-4 p-4 sm:p-5">
          <p className="text-sm text-gray-700">
            <b>{created.shopName}</b> is saved. Add these to <b>their</b> Vercel project&apos;s Environment Variables, then redeploy it. The shop picks up its subscription (and the store details you pre-filled) the first time it starts.
          </p>
          <CopyRow label="Licence key (LICENSE_KEY)" value={created.licenseKey} />
          <CopyRow label="Licence server (LICENSE_SERVER_URL)" value={typeof window !== "undefined" ? window.location.origin : ""} />
          <CopyRow label="Client's deployment URL" value={created.deploymentUrl} />
          <p className="text-xs text-gray-500">
            Also set <code>VENDOR_WHATSAPP</code> on their deployment so its expiry banner can open your WhatsApp. Subscription ends on {formatDate(created.endDate)}.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href={`/admin/clients/${created.id}`} className="btn-primary">Open client</Link>
            <Link href="/admin/clients" className="btn-secondary">Back to clients</Link>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader title="New Client">
        <Link href="/admin/clients" className="btn-secondary">← Back</Link>
      </PageHeader>
      <form onSubmit={submit} className="max-w-2xl space-y-4">
        <section className="card space-y-3 p-4 sm:p-5">
          <h2 className="font-semibold text-gray-900">Client</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="n-shop">Shop Name *</label><input id="n-shop" className="input" value={f.shopName} onChange={set("shopName")} maxLength={80} required /></div>
            <div><label className="label" htmlFor="n-owner">Owner Name *</label><input id="n-owner" className="input" value={f.ownerName} onChange={set("ownerName")} maxLength={80} required /></div>
            <div><label className="label" htmlFor="n-email">Owner Email *</label><input id="n-email" className="input" type="email" value={f.ownerEmail} onChange={set("ownerEmail")} required /></div>
            <div><label className="label" htmlFor="n-phone">Owner Phone * <span className="font-normal text-gray-500">(with country code)</span></label><input id="n-phone" className="input" type="tel" value={f.ownerPhone} onChange={set("ownerPhone")} required /></div>
          </div>
          <div><label className="label" htmlFor="n-url">Deployment URL *</label><input id="n-url" className="input" type="url" inputMode="url" value={f.deploymentUrl} onChange={set("deploymentUrl")} placeholder="https://their-shop.vercel.app" required /></div>
        </section>

        <section className="card space-y-3 p-4 sm:p-5">
          <h2 className="font-semibold text-gray-900">Plan &amp; subscription</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="n-plan">Plan</label>
              <select id="n-plan" className="input" value={f.plan} onChange={set("plan")}>
                {PLANS.map((p) => <option key={p} value={p}>{PLAN_LABELS[p]}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="n-dur">Subscription duration</label>
              <select id="n-dur" className="input" value={f.duration} onChange={set("duration")} disabled={f.trial}>
                {DURATIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            </div>
          </div>
          {f.duration === "custom" && !f.trial && (
            <div className="sm:max-w-xs"><label className="label" htmlFor="n-date">Ends on (last valid day)</label><input id="n-date" className="input" type="date" value={f.customDate} onChange={set("customDate")} required /></div>
          )}
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3">
            <input type="checkbox" className="h-5 w-5 accent-indigo-600" checked={f.trial} onChange={(e) => setF((x) => ({ ...x, trial: e.target.checked }))} />
            <span className="text-sm text-gray-800"><b>Trial</b> — {TRIAL_DAYS} days instead</span>
          </label>
          <div><label className="label" htmlFor="n-notes">Notes <span className="font-normal text-gray-500">(internal)</span></label><textarea id="n-notes" className="input" rows={2} value={f.notes} onChange={set("notes")} maxLength={2000} /></div>
        </section>

        <section className="card space-y-3 p-4 sm:p-5">
          <div>
            <h2 className="font-semibold text-gray-900">Store settings to pre-fill <span className="text-xs font-normal text-gray-500">(optional)</span></h2>
            <p className="text-xs text-gray-500">Applied to the shop&apos;s Settings the first time their deployment checks in.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="s-name">Store / Shop Name</label><input id="s-name" className="input" value={f.sShopName} onChange={set("sShopName")} maxLength={80} /></div>
            <div><label className="label" htmlFor="s-gst">GST Number</label><input id="s-gst" className="input" value={f.sGst} onChange={set("sGst")} maxLength={30} /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="s-addr">Address</label><textarea id="s-addr" className="input" rows={2} value={f.sAddress} onChange={set("sAddress")} maxLength={500} /></div>
            <div><label className="label" htmlFor="s-upi">UPI ID</label><input id="s-upi" className="input" autoCapitalize="none" value={f.sUpiId} onChange={set("sUpiId")} placeholder="shopname@upi" maxLength={80} /></div>
            <div><label className="label" htmlFor="s-upin">UPI Name</label><input id="s-upin" className="input" value={f.sUpiName} onChange={set("sUpiName")} maxLength={60} /></div>
            <div><label className="label" htmlFor="s-wa">WhatsApp number for the shop</label><input id="s-wa" className="input" type="tel" value={f.sWhatsapp} onChange={set("sWhatsapp")} placeholder="+91 …" maxLength={30} /></div>
          </div>
        </section>

        <div className="flex justify-end gap-2">
          <Link href="/admin/clients" className="btn-secondary">Cancel</Link>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? "Creating…" : "Create client"}</button>
        </div>
      </form>
    </>
  );
}
