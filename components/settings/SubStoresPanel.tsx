"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { SubStore } from "@/lib/types";
import { EmptyState, Modal, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";

export default function SubStoresPanel() {
  const toast = useToast();
  const [stores, setStores] = useState<SubStore[] | null>(null);
  const [editing, setEditing] = useState<SubStore | "new" | null>(null);
  const [form, setForm] = useState({ name: "", address: "", phone: "" });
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
    setForm(s === "new" ? { name: "", address: "", phone: "" } : { name: s.name, address: s.address ?? "", phone: s.phone ?? "" });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return setError("Name is required");
    setBusy(true);
    try {
      if (editing === "new") await api("/api/sub-stores", { method: "POST", json: form });
      else if (editing) await api(`/api/sub-stores/${editing.id}`, { method: "PUT", json: form });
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
            <li key={s.id} className="flex items-start justify-between gap-2 px-4 py-3">
              <div className="min-w-0">
                <p className="font-medium text-gray-900">{s.name}</p>
                {s.address && <p className="whitespace-pre-line text-sm text-gray-600">{s.address}</p>}
                {s.phone && <p className="text-sm text-gray-500">📞 {s.phone}</p>}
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
              <label className="label" htmlFor="ss-name">Name *</label>
              <input id="ss-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
            </div>
            <div>
              <label className="label" htmlFor="ss-phone">Phone</label>
              <input id="ss-phone" className="input" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="ss-addr">Address</label>
              <textarea id="ss-addr" className="input" rows={3} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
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
