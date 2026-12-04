"use client";

import { useEffect, useState } from "react";
import { formatMoney } from "@/lib/format";
import UpiPayPanel from "@/app/track/[token]/UpiPayPanel";

type State = "missing" | "paid" | "expired" | "open";

/**
 * "Payment Request from <shop>": the ways to pay an advance (same panel as the tracking page). There is NO "I have paid" here and nothing the customer
 * does can record a payment: the shop sees the money in its own UPI app and confirms it in OptiBill.
 */
export default function PayClient(p: { id: string; state: State; shopName: string; shopPhone: string | null; customerName: string | null; amount: number; upi: { id: string | null } | null; shopWhatsapp: string | null; upiReference: string | null; confirmedVia?: string | null }) {
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirmPaid() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/pending-payment/${p.id}/customer-confirm`, { method: "POST" });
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
  // tells the shop the link was opened (a bell message: "watch your UPI app"); records nothing
  useEffect(() => {
    if (p.state !== "open") return;
    try {
      if (sessionStorage.getItem(`optibill-opened:${p.id}`)) return;
      sessionStorage.setItem(`optibill-opened:${p.id}`, "1");
    } catch {
      /* private mode: the server keeps one message per half hour anyway */
    }
    void fetch(`/api/pending-payment/${p.id}/opened`, { method: "POST" }).catch(() => {});
  }, [p.id, p.state]);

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
        <p className="mt-1 text-lg font-bold text-green-900">Payment received. Thank you!</p>
        <p className="mt-1 text-sm text-green-900">{p.shopName} has been told you paid {formatMoney(p.amount)} and will check it in their UPI app.</p>
      </section>
    );
  if (p.state === "paid")
    return (
      <section className="rounded-2xl border-2 border-green-400 bg-green-50 p-5 text-center" aria-label="Payment confirmed by the shop">
        <div className="text-4xl">✅</div>
        <p className="mt-1 text-lg font-bold text-green-900">Payment received. Thank you!</p>
        <p className="mt-1 text-sm text-green-900">{p.confirmedVia === "customer" ? `${p.shopName} has been told you paid ${formatMoney(p.amount)}.` : `${p.shopName} has confirmed your payment of ${formatMoney(p.amount)}.`}</p>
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
        <div className="mt-3">
          {/* qrSrc is intentionally omitted: the customer is already on this page (they arrived by opening the WhatsApp link or scanning
              the shop's URL QR). Showing another QR here would just re-open this same page. The app buttons below are what they need. */}
          <UpiPayPanel shopName={p.shopName} upiId={p.upi.id} tr={p.upiReference} amount={p.amount} note={`OPTIBILL-ADV-${p.id.slice(-6).toUpperCase()}`} shopWhatsapp={p.shopWhatsapp} />
          {/* The confirm button: after tapping a UPI app button and paying, the customer comes back to this page and taps this.
              This is the internally-linked confirmation: one specific payment request → one /pay page → one confirm call. */}
          <button type="button" className="btn mt-4 min-h-[60px] w-full bg-green-600 text-xl font-extrabold text-white hover:bg-green-700 active:scale-95" onClick={confirmPaid} disabled={busy}>
            {busy ? "Sending…" : `✅ I paid ${formatMoney(p.amount)} — tap to confirm`}
          </button>
          <p className="mt-1 text-center text-xs text-gray-500">Tap after you have paid. The shop will be notified instantly.</p>
          {error && <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        </div>
      ) : (
        <p className="mt-3 rounded-lg bg-white/70 px-3 py-2 text-sm text-gray-700">UPI payment is not set up at the shop. Please pay at the shop{p.shopPhone ? ` or call ${p.shopPhone}` : ""}.</p>
      )}
    </section>
  );
}
