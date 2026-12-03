"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatMoney } from "@/lib/format";
import { deliveryChargeFor, tierLabel, type DeliveryTier } from "@/lib/delivery";
import { upiReference } from "@/lib/balance";
import { haversineDistance } from "@/lib/distance";
import UpiPayPanel from "./UpiPayPanel";

export interface DeliveryFormProps {
  token: string;
  billNo: string;
  shopName: string;
  /** the shop's WhatsApp number (digits), for questions: a screenshot is never treated as proof of payment */
  shopWhatsapp: string | null;
  chargeType: "fixed" | "per_km" | "tiered";
  /** the zones of a tiered shop */
  tiers?: DeliveryTier[];
  fixedCharge: number | null;
  perKm: number;
  note: string | null;
  /** the shop's position (Settings → Shop). null = not set: no GPS button, the distance is typed / picked as before */
  shopLat?: number | null;
  shopLng?: number | null;
  /** the balance still due on the bill, read on the server: it is paid together with the delivery (0 = nothing to add) */
  balance: number;
  /** null = the shop takes no UPI payments here (only cash on delivery is offered) */
  upi: { id: string | null; name: string | null; qrImage: string | null } | null;
}

/** The home-delivery request: address, how the delivery charge will be paid (cash on delivery, or UPI now), then send. */
export default function DeliveryRequestForm(p: DeliveryFormProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState("");
  const [km, setKm] = useState("");
  const [methodPick, setMethod] = useState<"COD" | "UPI">("COD");
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  // GPS: the customer allows location, the straight-line distance to the shop fills the distance box
  const [gps, setGps] = useState<"idle" | "asking" | "done" | "denied">("idle");
  const hasShopLocation = p.shopLat != null && p.shopLng != null && p.chargeType !== "fixed";
  function useMyLocation() {
    if (!navigator.geolocation) return setGps("denied");
    setGps("asking");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const d = haversineDistance(pos.coords.latitude, pos.coords.longitude, p.shopLat as number, p.shopLng as number);
        setKm(String(Math.max(0.1, Math.round(d * 10) / 10)));
        setGps("done");
      },
      () => setGps("denied"),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 }
    );
  }
  const [error, setError] = useState("");

  const distance = Number(km);
  const tiers = p.tiers ?? [];
  const tiered = p.chargeType === "tiered";
  const charge = deliveryChargeFor(
    { deliveryEnabled: true, deliveryChargeType: p.chargeType, deliveryFixedCharge: p.fixedCharge, deliveryPerKm: p.perKm, deliveryMinOrder: null, deliveryChargeTiers: tiers },
    p.chargeType === "fixed" ? null : distance
  );
  // A tiered shop without a distance: the shop picks the zone when it confirms, so the amount isn't known yet (cash on delivery only)
  const chargePending = tiered && charge == null;
  const method: "COD" | "UPI" = chargePending ? "COD" : methodPick;
  const range = tiered && tiers.length > 0 ? `${formatMoney(Math.min(...tiers.map((t) => t.charge)))} – ${formatMoney(Math.max(...tiers.map((t) => t.charge)))}` : "";

  // Balance + delivery are paid as one amount; the UPI note says so, so the shop can match it to the bill
  const total = charge != null ? Math.round((charge + p.balance) * 100) / 100 : chargePending && p.balance > 0 ? p.balance : null;
  const note = upiReference(p.billNo, { balance: p.balance > 0, delivery: true });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!address.trim()) return setError("Please enter your full address");
    if (p.chargeType === "per_km" && !(distance > 0)) return setError("Please enter the approximate distance in km");
    if (tiered && km.trim() !== "" && !(distance > 0)) return setError("Enter the distance in km, or leave it empty");
    setBusy(true);
    try {
      const res = await fetch(`/api/track/${p.token}/delivery`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address, paymentMethod: method, ...(p.chargeType === "per_km" || (tiered && distance > 0) ? { distanceKm: distance } : {}) }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error || "Something went wrong. Please try again.");
        return;
      }
      router.refresh(); // the page now shows "Your delivery request has been sent!"
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <section className="rounded-2xl border-2 border-indigo-500 bg-gradient-to-br from-indigo-600 to-violet-600 p-5 text-center text-white shadow-lg" aria-label="Home delivery">
        <p className="text-2xl font-extrabold">🛵 Want it delivered to your door?</p>
        <p className="mt-1 text-sm text-indigo-100">Delivery available for this order</p>
        <button type="button" onClick={() => setOpen(true)} className="mt-4 inline-flex min-h-[52px] w-full items-center justify-center rounded-xl bg-white px-4 text-lg font-bold text-indigo-700 shadow hover:bg-indigo-50">
          Request Home Delivery →
        </button>
      </section>
    );
  }

  const chargeText = charge != null ? formatMoney(charge) : "—";
  return (
    <section className="card border-2 border-indigo-200 p-4" aria-label="Home delivery request">
      <h2 className="mb-3 text-lg font-bold text-indigo-800">🛵 Request Home Delivery</h2>
      <form ref={formRef} onSubmit={submit} className="space-y-4">
        {p.note && <p className="whitespace-pre-line rounded-lg bg-gray-50 p-3 text-xs text-gray-600">{p.note}</p>}
        <div>
          <label className="label" htmlFor="dr-addr">Full address</label>
          <textarea id="dr-addr" className="input" rows={3} value={address} onChange={(e) => setAddress(e.target.value)} maxLength={500} autoComplete="street-address" placeholder="House no., street, area, landmark, pincode" />
        </div>
        {p.chargeType === "per_km" && (
          <div>
            <label className="label" htmlFor="dr-km">Approximate distance from the shop (km)</label>
            <input id="dr-km" className="input" type="number" inputMode="decimal" min="0" step="any" value={km} onChange={(e) => setKm(e.target.value)} placeholder="e.g. 4.5" />
          </div>
        )}
        {tiered && tiers.length > 0 && (
          <div>
            <label className="label" htmlFor="dr-km2">Approximate distance from the shop (km) <span className="font-normal text-gray-400">— optional</span></label>
            <input id="dr-km2" className="input" type="number" inputMode="decimal" min="0" step="any" value={km} onChange={(e) => setKm(e.target.value)} placeholder="e.g. 4.5" />
            <ul className="mt-1.5 space-y-0.5 text-xs text-gray-600" aria-label="Delivery zones">
              {tiers.map((t, i) => <li key={i}>{tierLabel(tiers, i)}: <b>{formatMoney(t.charge)}</b></li>)}
            </ul>
            {chargePending && <p className="mt-1 text-xs text-gray-500">Not sure? Leave it empty: the shop will confirm the delivery charge.</p>}
          </div>
        )}
        {hasShopLocation && (
          <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm">
            <button type="button" className="btn-secondary w-full" onClick={useMyLocation} disabled={gps === "asking"}>
              {gps === "asking" ? "Finding your location…" : "📍 Allow location to auto-calculate delivery charge"}
            </button>
            {gps === "done" && charge != null && distance > 0 && (
              <p className="mt-2 font-semibold text-indigo-900" role="status">Delivery charge for {distance} km: {formatMoney(charge)}</p>
            )}
            {gps === "denied" && <p className="mt-2 text-xs text-gray-700" role="status">We could not get your location. Please {tiered ? "enter the distance yourself, or leave it empty" : "enter the distance yourself"}.</p>}
            <p className="mt-1 text-xs text-gray-500">Your location is only used here to measure the straight-line distance to the shop. It is not saved.</p>
          </div>
        )}
        {p.balance > 0 ? (
          <dl className="space-y-1 rounded-lg bg-indigo-50 px-3 py-2 text-sm" aria-label="Amount to pay">
            <div className="flex justify-between gap-3"><dt className="text-indigo-900">💳 Pay Balance</dt><dd className="font-semibold text-indigo-900">{formatMoney(p.balance)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-indigo-900">🛵 Delivery{p.chargeType === "per_km" ? ` (${formatMoney(p.perKm)} per km)` : ""}</dt><dd className="font-semibold text-indigo-900">{chargePending ? `${range} (shop confirms)` : chargeText}</dd></div>
            <div className="flex justify-between gap-3 border-t border-indigo-200 pt-1"><dt className="font-bold text-indigo-900">{chargePending ? "Balance now, delivery to be confirmed" : "Total"}</dt><dd className="text-lg font-extrabold text-indigo-700">{total != null ? formatMoney(total) : "—"}</dd></div>
          </dl>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-lg bg-indigo-50 px-3 py-2 text-sm">
            <span className="text-indigo-900">{p.chargeType === "per_km" ? `Delivery charge (${formatMoney(p.perKm)} per km)` : "Delivery charge"}</span>
            <span className="shrink-0 text-lg font-bold text-indigo-700">{chargePending ? <span className="text-sm">{range}<span className="block text-xs font-normal text-gray-500">the shop confirms</span></span> : chargeText}</span>
          </div>
        )}

        <fieldset>
          <legend className="label">Payment method</legend>
          <div className="space-y-1">
            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-gray-200 px-3 text-sm has-[:checked]:border-indigo-500 has-[:checked]:bg-indigo-50">
              <input type="radio" name="dr-method" className="h-4 w-4 accent-indigo-600" checked={method === "COD"} onChange={() => setMethod("COD")} />
              Cash on Delivery (COD)
            </label>
            {p.upi && !chargePending && (
              <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-gray-200 px-3 text-sm has-[:checked]:border-indigo-500 has-[:checked]:bg-indigo-50">
                <input type="radio" name="dr-method" className="h-4 w-4 accent-indigo-600" checked={method === "UPI"} onChange={() => setMethod("UPI")} />
                Pay via UPI now
              </label>
            )}
          </div>
        </fieldset>

        {method === "COD" && chargePending && (
          <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
            You will pay {p.balance > 0 && <><b>{formatMoney(p.balance)}</b> balance plus </>}the delivery charge ({range}, confirmed by the shop) in cash when your order is delivered.
          </p>
        )}
        {method === "COD" && !chargePending && total != null && (
          <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
            You will pay <b>{formatMoney(total)}</b> in cash when your order is delivered{p.balance > 0 ? " (balance and delivery together)" : ""}.
          </p>
        )}

        {method === "UPI" && p.upi && (
          <UpiPayPanel
            shopName={p.shopName}
            upiId={p.upi.id}
            qrImage={p.upi.qrImage}
            amount={total}
            note={note}
            rows={p.balance > 0 && charge != null ? [{ label: "Balance due", amount: p.balance }, { label: "Delivery charge", amount: charge }] : undefined}
            shopWhatsapp={p.shopWhatsapp}
            onConfirmPaid={() => formRef.current?.requestSubmit()}
          />
        )}

        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button type="submit" className="btn-primary min-h-[48px] w-full" disabled={busy || (method === "UPI" && total == null)}>
          {busy ? "Sending…" : method === "UPI" ? "I have paid, submit request" : "Submit delivery request"}
        </button>
        <button type="button" className="w-full text-center text-sm text-gray-500 underline" onClick={() => setOpen(false)} disabled={busy}>Not now</button>
      </form>
    </section>
  );
}
