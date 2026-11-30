"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { FAVICON_IMAGE, LOGO_IMAGE } from "@/lib/imageUpload";
import type { SubStore } from "@/lib/types";
import { EmptyState, Modal, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import ImageField from "@/components/ImageField";

const blank = { name: "", tagline: "", address: "", phone: "", email: "", gstNumber: "" };

export default function SubStoresPanel() {
  const toast = useToast();
  const [stores, setStores] = useState<SubStore[] | null>(null);
  const [editing, setEditing] = useState<SubStore | "new" | null>(null);
  const [form, setForm] = useState(blank);
  const [logo, setLogo] = useState<string | null>(null);
  const [favicon, setFavicon] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setStores(await api<SubStore[]>("/api/sub-stores"));
    } catch (e) {
      toast.error((e as Error).message);
      setStores([]);
    }
  }, [toast]);
  useEffect(() => {
    load();
  }, [load]);

  function open(s: SubStore | "new") {
    setEditing(s);
    setError("");
    if (s === "new") {
      setForm(blank);
      setLogo(null);
      setFavicon(null);
    } else {
      setForm({ name: s.name, tagline: s.tagline ?? "", address: s.address ?? "", phone: s.phone ?? "", email: s.email ?? "", gstNumber: s.gstNumber ?? "" });
      setLogo(s.logoBase64);
      setFavicon(s.faviconBase64);
    }
  }
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return setError("Store name is required");
    setBusy(true);
    setError("");
    try {
      const body = { ...form, logoBase64: logo, faviconBase64: favicon };
      if (editing === "new") await api("/api/sub-stores", { method: "POST", json: body });
      else if (editing) await api(`/api/sub-stores/${editing.id}`, { method: "PUT", json: body });
      toast.success("Sub-store saved");
      setEditing(null);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="mb-3 text-sm text-gray-600">
        Each branch can have its own logo, name, GST number and address. Bills made at a branch use the branch&apos;s branding on the PDF,
        receipt, WhatsApp message and tracking page.
      </p>
      <div className="mb-3 flex justify-end">
        <button className="btn-primary" onClick={() => open("new")}>+ Add Sub-Store</button>
      </div>
      {stores === null ? (
        <Spinner />
      ) : stores.length === 0 ? (
        <div className="card">
          <EmptyState icon="🏬" title="No sub-stores yet" hint="Add a branch, then create Sub-Store Staff users who work there." />
        </div>
      ) : (
        <ul className="card divide-y divide-gray-100">
          {stores.map((s) => (
            <li key={s.id} className="flex items-start justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
                  {s.logoBase64 ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={s.logoBase64} alt="" className="max-h-full max-w-full object-contain" />
                  ) : (
                    <span className="text-xl">🏬</span>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="font-medium text-gray-900">{s.name}</p>
                  {s.tagline && <p className="text-xs text-gray-500">{s.tagline}</p>}
                  {s.address && <p className="whitespace-pre-line text-sm text-gray-600">{s.address}</p>}
                  <p className="text-xs text-gray-500">
                    {[s.phone && `📞 ${s.phone}`, s.email, s.gstNumber && `GSTIN ${s.gstNumber}`].filter(Boolean).join("  ·  ")}
                  </p>
                </div>
              </div>
              <button className="btn-icon shrink-0" onClick={() => open(s)} aria-label={`Edit ${s.name}`}>✏️</button>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <Modal title={editing === "new" ? "Add Sub-Store" : "Edit Sub-Store"} onClose={() => setEditing(null)}>
          <form onSubmit={save} className="space-y-3">
            <div>
              <label className="label" htmlFor="ss-name">Store name *</label>
              <input id="ss-name" className="input" value={form.name} onChange={set("name")} autoFocus maxLength={80} />
            </div>
            <div>
              <label className="label" htmlFor="ss-tag">Tagline</label>
              <input id="ss-tag" className="input" value={form.tagline} onChange={set("tagline")} maxLength={120} />
            </div>
            <ImageField label="Logo" value={logo} onChange={setLogo} limits={LOGO_IMAGE} fallback="🏬" hint="Shown on this branch's bills. Without one, the main shop's logo is used." />
            <ImageField label="Favicon (browser tab icon)" value={favicon} onChange={setFavicon} limits={FAVICON_IMAGE} accept="image/png,image/jpeg,image/x-icon,image/vnd.microsoft.icon,.ico" previewClass="h-12 w-12" fallback="🏬" />
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="ss-gst">GST number</label>
                <input id="ss-gst" className="input uppercase" value={form.gstNumber} onChange={set("gstNumber")} maxLength={30} />
              </div>
              <div>
                <label className="label" htmlFor="ss-phone">Phone</label>
                <input id="ss-phone" className="input" type="tel" value={form.phone} onChange={set("phone")} maxLength={30} />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="ss-email">Email</label>
              <input id="ss-email" className="input" type="email" autoCapitalize="none" value={form.email} onChange={set("email")} maxLength={120} />
            </div>
            <div>
              <label className="label" htmlFor="ss-addr">Address</label>
              <textarea id="ss-addr" className="input" rows={3} value={form.address} onChange={set("address")} maxLength={500} />
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
