"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatMoney } from "@/lib/format";

export default function DeliveryRequestForm({ token, perKm, note }: { token: string; perKm: number; note: string | null }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [km, setKm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const distance = Number(km);
  const charge = Number.isFinite(distance) && distance > 0 ? Math.round(distance * perKm * 100) / 100 : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!name.trim() || !address.trim()) return setError("Please enter your name and address");
    if (!(distance > 0)) return setError("Please enter the approximate distance in km");
    setBusy(true);
    try {
      const res = await fetch(`/api/track/${token}/delivery`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerName: name, address, distanceKm: distance }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error || "Something went wrong. Please try again.");
        return;
      }
      router.refresh(); // shows the "waiting for the shop to confirm" state
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {note && <p className="whitespace-pre-line rounded-lg bg-gray-50 p-3 text-xs text-gray-600">{note}</p>}
      <div>
        <label className="label" htmlFor="dr-name">Your name</label>
        <input id="dr-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoComplete="name" />
      </div>
      <div>
        <label className="label" htmlFor="dr-addr">Delivery address</label>
        <textarea id="dr-addr" className="input" rows={3} value={address} onChange={(e) => setAddress(e.target.value)} maxLength={500} autoComplete="street-address" />
      </div>
      <div>
        <label className="label" htmlFor="dr-km">Approximate distance from the shop (km)</label>
        <input id="dr-km" className="input" type="number" inputMode="decimal" min="0" step="any" value={km} onChange={(e) => setKm(e.target.value)} placeholder="e.g. 4.5" />
      </div>
      <div className="flex items-center justify-between gap-3 rounded-lg bg-indigo-50 px-3 py-2 text-sm">
        <span className="text-indigo-900">Delivery charge ({formatMoney(perKm)} per km)</span>
        <span className="shrink-0 text-lg font-bold text-indigo-700">{charge !== null ? formatMoney(charge) : "—"}</span>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? "Sending…" : "Confirm Delivery Request"}</button>
      <p className="text-center text-xs text-gray-500">The shop will confirm your request. The final charge is calculated by the shop.</p>
    </form>
  );
}
