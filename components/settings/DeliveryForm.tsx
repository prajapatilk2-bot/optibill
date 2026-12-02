"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useShop } from "@/components/SessionContext";
import { useToast } from "@/components/Toast";
import { checkTiers, MAX_DELIVERY_TIERS } from "@/lib/delivery";

interface ZoneRow { upTo: string; charge: string }

export default function DeliveryForm() {
  const shop = useShop();
  const router = useRouter();
  const toast = useToast();
  const [enabled, setEnabled] = useState(shop.deliveryEnabled);
  const [chargeType, setChargeType] = useState<"fixed" | "per_km" | "tiered">(shop.deliveryChargeType);
  // Tiered zones: all but the last are "Up to N km"; the last is "Beyond that" (its distance is the zone before it)
  const [zones, setZones] = useState<ZoneRow[]>(() =>
    shop.deliveryChargeTiers && shop.deliveryChargeTiers.length >= 2
      ? shop.deliveryChargeTiers.map((t) => ({ upTo: t.upToKm != null ? String(t.upToKm) : "", charge: String(t.charge) }))
      : [{ upTo: "5", charge: "50" }, { upTo: "", charge: "100" }]
  );
  const setZone = (i: number, patch: Partial<ZoneRow>) => setZones((z) => z.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const addZone = () => setZones((z) => (z.length >= MAX_DELIVERY_TIERS ? z : [...z.slice(0, -1), { upTo: "", charge: "" }, z[z.length - 1]])); // a new zone goes before "Beyond"
  const removeZone = (i: number) => setZones((z) => (z.length <= 2 ? z : z.filter((_, k) => k !== i)));
  const zoneJson = zones.map((z, i) => ({ upToKm: i === zones.length - 1 ? null : z.upTo, charge: z.charge }));
  const [fixed, setFixed] = useState(shop.deliveryFixedCharge != null ? String(shop.deliveryFixedCharge) : "");
  const [perKm, setPerKm] = useState(String(shop.deliveryPerKm || ""));
  const [minOrder, setMinOrder] = useState(shop.deliveryMinOrder != null ? String(shop.deliveryMinOrder) : "");
  const [note, setNote] = useState(shop.deliveryNote ?? "");
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (enabled && chargeType === "fixed" && !(Number(fixed) > 0)) return toast.error("Enter the fixed delivery charge");
    if (enabled && chargeType === "per_km" && !(Number(perKm) > 0)) return toast.error("Enter the per-km delivery charge");
    if (enabled && chargeType === "tiered") {
      const c = checkTiers(zoneJson);
      if ("error" in c) return toast.error(c.error);
    }
    setSaving(true);
    try {
      await api("/api/settings", {
        method: "PUT",
        json: {
          deliveryEnabled: enabled,
          deliveryChargeType: chargeType,
          deliveryFixedCharge: fixed === "" ? null : fixed,
          deliveryPerKm: perKm || 0,
          ...(chargeType === "tiered" ? { deliveryChargeTiers: zoneJson } : {}),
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
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm">
              <input type="radio" name="d-type" className="h-4 w-4 accent-indigo-600" checked={chargeType === "tiered"} onChange={() => setChargeType("tiered")} />
              Tiered (fixed zones)
            </label>
          </div>
        </fieldset>
        {chargeType === "tiered" && (
          <fieldset className="space-y-2 rounded-lg border border-gray-200 p-3" aria-label="Delivery zones">
            <legend className="label px-1">Delivery zones</legend>
            {zones.map((z, i) => {
              const last = i === zones.length - 1;
              return (
                <div key={i} className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label={`Zone ${i + 1}`}>
                  <span className="w-14 shrink-0 font-medium text-gray-700">Zone {i + 1}:</span>
                  {last ? (
                    <span className="text-gray-700">Beyond {zones[i - 1]?.upTo || "…"} km</span>
                  ) : (
                    <>
                      <span className="text-gray-700">Up to</span>
                      <input className="input-sm w-20 text-right" type="number" inputMode="decimal" min="0" step="any" value={z.upTo} onChange={(e) => setZone(i, { upTo: e.target.value })} aria-label={`Zone ${i + 1} distance in km`} placeholder="5" />
                      <span className="text-gray-700">km</span>
                    </>
                  )}
                  <span className="text-gray-400">→</span>
                  <span className="text-gray-700">₹</span>
                  <input className="input-sm w-24 text-right" type="number" inputMode="decimal" min="0" step="any" value={z.charge} onChange={(e) => setZone(i, { charge: e.target.value })} aria-label={`Zone ${i + 1} charge`} placeholder={last ? "100" : "50"} />
                  {zones.length > 2 && (
                    <button type="button" className="h-9 w-9 rounded-md text-gray-400 hover:bg-red-50 hover:text-red-600" onClick={() => removeZone(i)} aria-label={`Remove zone ${i + 1}`}>✕</button>
                  )}
                </div>
              );
            })}
            {zones.length < MAX_DELIVERY_TIERS && (
              <button type="button" className="btn-secondary min-h-[36px] px-3 text-sm" onClick={addZone}>+ Add Zone</button>
            )}
            <p className="text-xs text-gray-500">
              The customer may enter how far they are; if they don&apos;t, you pick the zone when you confirm the delivery.
            </p>
          </fieldset>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className={chargeType === "tiered" ? "hidden" : ""}>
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
