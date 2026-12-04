"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { formatMoney } from "@/lib/format";
import { upiReference } from "@/lib/balance";
import UpiPayPanel from "./UpiPayPanel";

export interface BalanceCardProps {
  token: string;
  billNo: string;
  shopName: string;
  shopWhatsapp: string | null;
  /** the balance still due, read on the server (never typed or sent by the browser) */
  balance: number;
  /** what the customer has already told the shop about this balance */
  status: "PENDING" | "CONFIRMED" | "REJECTED" | null;
  method: "UPI" | "COD" | "STORE" | null;
  /** this balance is part of the home-delivery request (one combined payment) */
  withDelivery: boolean;
  /** null = the shop takes no UPI payments here */
  upi: { id: string | null } | null;
}

/** "💳 Balance Payment Due": pay the rest of the bill by UPI now, or say it will be paid at the shop / on pickup. Nothing is confirmed here: the shop checks and confirms. */
export default function BalancePaymentCard(p: BalanceCardProps) {
  const router = useRouter();
  const [mode, setMode] = useState<"choose" | "upi">("choose");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Tells the shop the payment options were opened (a bell message: "watch your UPI app"). It records no payment; at most once per visit.
  useEffect(() => {
    if (!p.upi || p.status === "PENDING") return;
    try {
      if (sessionStorage.getItem(`optibill-opened:${p.token}`)) return;
      sessionStorage.setItem(`optibill-opened:${p.token}`, "1");
    } catch {
      /* private mode: it may be sent again, the server only keeps one per half hour */
    }
    void fetch(`/api/track/${p.token}/opened`, { method: "POST" }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function send(method: "UPI" | "STORE") {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/track/${p.token}/balance`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ method }) }); // only the method: the amount is the bill's balance, read by the server
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error || "Something went wrong. Please try again.");
        return;
      }
      router.refresh();
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  // ---- already told the shop: show where it stands
  if (p.status === "PENDING") {
    return (
      <section className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4" aria-label="Balance payment">
        <h2 className="text-lg font-bold text-amber-900">💳 Balance Payment — {formatMoney(p.balance)}</h2>
        {p.withDelivery ? (
          <p className="mt-1 text-sm text-amber-900">
            {p.method === "UPI" ? "⚠️ Paid together with your delivery. Your request is pending shop confirmation: the shop will verify your payment." : "You will pay this in cash together with your delivery."}
          </p>
        ) : p.method === "UPI" ? (
          <p className="mt-1 text-sm text-amber-900">⚠️ Your payment is pending shop confirmation. The shop will verify your payment in their UPI app and confirm.</p>
        ) : (
          <p className="mt-1 text-sm font-medium text-green-800">✓ Noted! Please bring {formatMoney(p.balance)} when you pick up your order.</p>
        )}
      </section>
    );
  }

  return (
    <section className="rounded-2xl border-2 border-rose-400 bg-gradient-to-br from-rose-50 to-amber-50 p-4 shadow" aria-label="Balance payment">
      <h2 className="text-lg font-extrabold text-rose-900">💳 Balance Payment Due</h2>
      <p className="mt-1 text-3xl font-extrabold text-rose-700">{formatMoney(p.balance)}</p>
      <p className="text-sm text-gray-700">remaining on this bill</p>
      {p.status === "REJECTED" && <p className="mt-2 rounded-lg bg-white/70 px-3 py-2 text-sm text-red-700">The shop could not find your earlier UPI payment. Please try again, or pay at the shop.</p>}

      {mode === "choose" ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {p.upi && (
            <button type="button" className="btn-primary min-h-[48px]" onClick={() => setMode("upi")} disabled={busy}>
              Pay via UPI
            </button>
          )}
          <button type="button" className="btn-secondary min-h-[48px]" onClick={() => send("STORE")} disabled={busy}>
            {busy ? "Sending…" : "Pay at Store / on Pickup"}
          </button>
        </div>
      ) : (
        p.upi && (
          <div className="mt-3 space-y-3">
            <UpiPayPanel shopName={p.shopName} upiId={p.upi.id} qrSrc={`/api/track/${p.token}/qr`} amount={p.balance} note={upiReference(p.billNo, { balance: true, delivery: false })} shopWhatsapp={p.shopWhatsapp} />
            <button type="button" className="btn mt-1 min-h-[56px] w-full bg-green-600 text-lg font-extrabold text-white hover:bg-green-700" onClick={() => send("UPI")} disabled={busy}>
              {busy ? "Sending…" : `✅ Paid ${formatMoney(p.balance)}? Tap to confirm`}
            </button>
            <button type="button" className="w-full text-center text-sm text-gray-500 underline" onClick={() => setMode("choose")} disabled={busy}>Back</button>
          </div>
        )
      )}
      {error && <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </section>
  );
}
