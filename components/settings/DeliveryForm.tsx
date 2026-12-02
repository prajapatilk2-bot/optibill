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
  const [chargeType, setChargeType] = useState<"fixed" | "per_km">(shop.deliveryChargeType === "per_km" ? "per_km" : "fixed");
  const [fixed, setFixed] = useState(shop.deliveryFixedCharge != null ? String(shop.deliveryFixedCharge) : "");
  const [perKm, setPerKm] = useState(String(shop.deliveryPerKm || ""));
  const [minOrder, setMinOrder] = useState(shop.deliveryMinOrder != null ? String(shop.deliveryMinOrder) : "");
  const [note, setNote] = useState(shop.deliveryNote ?? "");
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (enabled && chargeType === "fixed" && !(Number(fixed) > 0)) return toast.error("Enter the fixed delivery charge");
    if (enabled && chargeType === "per_km" && !(Number(perKm) > 0)) return toast.error("Enter the per-km delivery charge");
    setSaving(true);
    try {
      await api("/api/settings", {
        method: "PUT",
        json: {
          deliveryEnabled: enabled,
          deliveryChargeType: chargeType,
          deliveryFixedCharge: fixed === "" ? null : fixed,
          deliveryPerKm: perKm || 0,
          deliveryMinOrder: minOrder === "" ? null : minOrder,
          deliveryNote: note,
        },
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
        <fieldset>
          <legend className="label">Delivery charge type</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm">
              <input type="radio" name="d-type" className="h-4 w-4 accent-indigo-600" checked={chargeType === "fixed"} onChange={() => setChargeType("fixed")} />
              Fixed amount
            </label>
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm">
              <input type="radio" name="d-type" className="h-4 w-4 accent-indigo-600" checked={chargeType === "per_km"} onChange={() => setChargeType("per_km")} />
              Per km
            </label>
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            {chargeType === "fixed" ? (
              <>
                <label className="label" htmlFor="d-fixed">Fixed delivery charge (₹)</label>
                <input id="d-fixed" className="input" type="number" inputMode="decimal" min="0" step="any" value={fixed} onChange={(e) => setFixed(e.target.value)} placeholder="e.g. 50" />
              </>
            ) : (
              <>
                <label className="label" htmlFor="d-km">Charge per km (₹)</label>
                <input id="d-km" className="input" type="number" inputMode="decimal" min="0" step="any" value={perKm} onChange={(e) => setPerKm(e.target.value)} placeholder="e.g. 20" />
              </>
            )}
          </div>
          <div>
            <label className="label" htmlFor="d-min">Minimum order for delivery (₹)</label>
            <input id="d-min" className="input" type="number" inputMode="decimal" min="0" step="any" value={minOrder} onChange={(e) => setMinOrder(e.target.value)} placeholder="Optional" />
            <p className="mt-1 text-xs text-gray-500">Internal only: customers never see this amount. Orders below it simply aren&apos;t offered delivery.</p>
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
