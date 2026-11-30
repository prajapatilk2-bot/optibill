"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useShop } from "@/components/SessionContext";
import { useToast } from "@/components/Toast";

export default function DeliveryForm() {
  const shop = useShop();
  const router = useRouter();
  const toast = useToast();
  const [enabled, setEnabled] = useState(shop.deliveryEnabled);
  const [perKm, setPerKm] = useState(String(shop.deliveryPerKm || ""));
  const [minOrder, setMinOrder] = useState(shop.deliveryMinOrder != null ? String(shop.deliveryMinOrder) : "");
  const [note, setNote] = useState(shop.deliveryNote ?? "");
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (enabled && !(Number(perKm) > 0)) return toast.error("Enter the per-km delivery charge");
    setSaving(true);
    try {
      await api("/api/settings", {
        method: "PUT",
        json: { deliveryEnabled: enabled, deliveryPerKm: perKm || 0, deliveryMinOrder: minOrder === "" ? null : minOrder, deliveryNote: note },
      });
      toast.success("Delivery settings saved");
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="card space-y-4 p-4 sm:p-5">
      <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3">
        <span>
          <span className="block font-medium text-gray-900">Offer home delivery</span>
          <span className="block text-xs text-gray-500">Customers can request delivery from their tracking page once the order is ready.</span>
        </span>
        <input type="checkbox" role="switch" className="h-6 w-11 shrink-0 cursor-pointer accent-indigo-600" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
      </label>

      <div className={enabled ? "space-y-4" : "pointer-events-none space-y-4 opacity-50"}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="d-km">Charge per km (₹)</label>
            <input id="d-km" className="input" type="number" inputMode="decimal" min="0" step="any" value={perKm} onChange={(e) => setPerKm(e.target.value)} placeholder="e.g. 20" />
          </div>
          <div>
            <label className="label" htmlFor="d-min">Minimum order for delivery (₹)</label>
            <input id="d-min" className="input" type="number" inputMode="decimal" min="0" step="any" value={minOrder} onChange={(e) => setMinOrder(e.target.value)} placeholder="Optional" />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="d-note">Delivery note / terms</label>
          <textarea id="d-note" className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Optional — shown to the customer, e.g. Delivery within 10 km, 1–2 days" />
        </div>
      </div>

      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={saving}>{saving ? "Saving…" : "Save delivery settings"}</button>
      </div>
    </form>
  );
}
