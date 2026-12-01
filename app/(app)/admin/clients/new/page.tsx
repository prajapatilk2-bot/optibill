"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import type { ClientRow } from "@/lib/clientTypes";
import { PageHeader } from "@/components/ui";
import { useToast } from "@/components/Toast";

const blank = {
  shopName: "", ownerName: "", ownerEmail: "", ownerPhone: "+91 ", notes: "",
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
          shopName: f.shopName, ownerName: f.ownerName, ownerEmail: f.ownerEmail, ownerPhone: f.ownerPhone, notes: f.notes,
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
            <b>{created.shopName}</b> is saved. Press <b>🚀 Deploy</b> on the Clients page to create its database and website; its address is filled in automatically when it goes live. The shop picks up its subscription (and the store details you pre-filled) the first time it starts.
          </p>
          <p className="text-xs text-gray-500">Deploying it yourself instead? Add these to <b>their</b> Vercel project&apos;s Environment Variables:</p>
          <CopyRow label="Licence key (LICENSE_KEY)" value={created.licenseKey} />
          <CopyRow label="Licence server (LICENSE_SERVER_URL)" value={typeof window !== "undefined" ? window.location.origin : ""} />
          <p className="text-xs text-gray-500">
            Also set <code>VENDOR_WHATSAPP</code> on their deployment so its expiry banner can open your WhatsApp.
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
          <div><label className="label" htmlFor="n-notes">Notes <span className="font-normal text-gray-500">(internal, optional)</span></label><textarea id="n-notes" className="input" rows={2} value={f.notes} onChange={set("notes")} maxLength={2000} /></div>
        </section>

        <div className="flex justify-end gap-2">
          <Link href="/admin/clients" className="btn-secondary">Cancel</Link>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </>
  );
}
