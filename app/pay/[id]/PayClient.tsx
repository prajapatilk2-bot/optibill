"use client";

import { useRef, useState } from "react";
import { formatMoney } from "@/lib/format";
import UpiPayPanel from "@/app/track/[token]/UpiPayPanel";

type State = "missing" | "paid" | "expired" | "open";

/** "Payment Request from <shop>": the UPI options for an advance payment (same panel as the tracking page), then "Yes, I've paid". */
export default function PayClient(p: { id: string; state: State; shopName: string; shopPhone: string | null; customerName: string | null; amount: number; upi: { id: string | null; qrImage: string | null } | null; shopWhatsapp: string | null }) {
  const [done, setDone] = useState(p.state === "paid");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const app = useRef<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/pending-payment/${p.id}/confirm`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(app.current ? { paymentApp: app.current } : {}) });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error || "Something went wrong. Please try again.");
        return;
      }
      setDone(true);
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (p.state === "missing")
    return (
      <div className="card p-6 text-center">
        <div className="mb-2 text-4xl">🔍</div>
        <p className="font-semibold text-gray-900">Payment request not found</p>
        <p className="mt-1 text-sm text-gray-500">Please check the link you received, or contact the shop.</p>
        {p.shopPhone && <p className="mt-3 text-sm">📞 {p.shopPhone}</p>}
      </div>
    );
  if (done)
    return (
      <section className="rounded-2xl border-2 border-green-400 bg-green-50 p-5 text-center" aria-label="Payment noted">
        <div className="text-4xl">✅</div>
        <p className="mt-1 text-lg font-bold text-green-900">Thank you!</p>
        <p className="mt-1 text-sm text-green-900">{p.shopName} has been told about your payment of {formatMoney(p.amount)}. The shop will check it in their UPI app.</p>
      </section>
    );
  if (p.state === "expired")
    return (
      <section className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-5 text-center" aria-label="Payment request expired">
        <div className="text-4xl">⏰</div>
        <p className="mt-1 text-lg font-bold text-amber-900">This payment request has expired</p>
        <p className="mt-1 text-sm text-amber-900">Please ask {p.shopName} to send a new one.{p.shopPhone ? ` 📞 ${p.shopPhone}` : ""}</p>
      </section>
    );
  return (
    <section className="rounded-2xl border-2 border-indigo-400 bg-gradient-to-br from-indigo-50 to-white p-4 shadow" aria-label="Payment request">
      <h2 className="text-lg font-extrabold text-indigo-900">Payment Request from {p.shopName}</h2>
      {p.customerName && <p className="text-sm text-gray-700">Hi {p.customerName} 👋</p>}
      <p className="mt-1 text-4xl font-extrabold text-indigo-700">{formatMoney(p.amount)}</p>
      <p className="text-sm text-gray-700">Advance payment for your order</p>
      {p.upi ? (
        <div className="mt-3 space-y-3">
          <UpiPayPanel shopName={p.shopName} upiId={p.upi.id} qrImage={p.upi.qrImage} amount={p.amount} note={`OPTIBILL-ADV-${p.id.slice(-6).toUpperCase()}`} shopWhatsapp={p.shopWhatsapp} onConfirmPaid={confirm} onPayTap={(a) => { app.current = a; }} />
          <p className="text-center text-xs text-gray-500">After you pay, come back to this page: it confirms by itself. Already paid?</p>
          <button type="button" className="btn-secondary min-h-[44px] w-full" onClick={confirm} disabled={busy}>{busy ? "Sending…" : "✅ Yes, I've paid"}</button>
        </div>
      ) : (
        <p className="mt-3 rounded-lg bg-white/70 px-3 py-2 text-sm text-gray-700">UPI payment is not set up at the shop. Please pay at the shop{p.shopPhone ? ` or call ${p.shopPhone}` : ""}.</p>
      )}
      {error && <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </section>
  );
}
