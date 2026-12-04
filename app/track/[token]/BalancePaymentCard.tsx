"use client";

import { useEffect, useRef, useState } from "react";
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

const POLL_MS = 3_000; // poll every 3 seconds while waiting (same as advance /pay page)

/**
 * "💳 Balance Payment Due": pay the rest of the bill by UPI now, or say it will be paid at the shop / on pickup.
 *
 * TWO paths to confirmation (either one completes the payment):
 *   1. SHOP confirms first → page polls /api/track/<token>/check every 3 s and auto-flips to
 *      "✅ Payment confirmed!" the moment the shop marks it paid — no customer tap needed.
 *   2. CUSTOMER confirms first → taps "✅ I paid – tap to confirm" → shop gets instant bell
 *      notification and verifies in their UPI app.
 *
 * The QR shown for desktop users is a URL QR (not a UPI intent). Scanning it opens this page on the
 * customer's phone, where they can tap the UPI app buttons and then confirm.
 */
export default function BalancePaymentCard(p: BalanceCardProps) {
  const router = useRouter();
  const [mode, setMode] = useState<"choose" | "upi">("choose");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // ── auto-poll: flip when shop confirms ────────────────────────────────────
  const [autoConfirmed, setAutoConfirmed] = useState(false);
  useEffect(() => {
    // only poll while in "PENDING" UPI state (customer has tapped confirm and is waiting for shop)
    if (p.status !== "PENDING" || p.method !== "UPI") return;
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch(`/api/track/${p.token}/check`, { cache: "no-store" });
        if (!res.ok || stop) return;
        const data = (await res.json()) as { balancePaymentStatus: string | null };
        if (stop) return;
        if (data.balancePaymentStatus === "CONFIRMED") setAutoConfirmed(true);
      } catch { /* network hiccup – retry next tick */ }
    };
    const t = setInterval(() => void tick(), POLL_MS);
    return () => { stop = true; clearInterval(t); };
  }, [p.status, p.method, p.token]);

  // Also poll while the UPI panel is open (before customer taps confirm), so if the shop somehow
  // confirms first (e.g. bank alert auto-detected), the page still flips.
  const [upiPanelAutoConfirmed, setUpiPanelAutoConfirmed] = useState(false);
  useEffect(() => {
    if (mode !== "upi") return;
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch(`/api/track/${p.token}/check`, { cache: "no-store" });
        if (!res.ok || stop) return;
        const data = (await res.json()) as { balancePaymentStatus: string | null; amountDue: number };
        if (stop) return;
        if (data.balancePaymentStatus === "CONFIRMED" || data.amountDue <= 0) setUpiPanelAutoConfirmed(true);
      } catch { /* retry */ }
    };
    const t = setInterval(() => void tick(), POLL_MS);
    return () => { stop = true; clearInterval(t); };
  }, [mode, p.token]);

  // ── visibilitychange: auto-notify shop when customer returns from UPI app ───
  // Mirrors the same logic in PayClient.tsx — see comments there.
  const hiddenAtRef = useRef<number | null>(null);
  const autoNotifiedRef = useRef(false);
  useEffect(() => {
    if (mode !== "upi") return;
    const handleVisibility = () => {
      if (document.hidden) {
        hiddenAtRef.current = Date.now();
      } else if (hiddenAtRef.current != null) {
        const awayMs = Date.now() - hiddenAtRef.current;
        hiddenAtRef.current = null;
        if (awayMs < 5_000 || awayMs > 30 * 60_000) return;
        if (autoNotifiedRef.current) return;
        autoNotifiedRef.current = true;
        void (async () => {
          // Check if already confirmed first
          try {
            const r = await fetch(`/api/track/${p.token}/check`, { cache: "no-store" });
            if (r.ok) {
              const d = (await r.json()) as { balancePaymentStatus: string | null; amountDue: number };
              if (d.balancePaymentStatus === "CONFIRMED" || d.amountDue <= 0) {
                setUpiPanelAutoConfirmed(true);
                return;
              }
            }
          } catch { /* network hiccup */ }
          // Auto-send notification (same as button tap)
          void send("UPI");
        })();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  // send uses only p.token (stable prop) and state setters — no extra deps needed
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, p.token]);

  // ── countdown timer (only shown while UPI panel is open) ──────────────────
  const panelOpenedAt = useRef<number | null>(null);
  const [secsLeft, setSecsLeft] = useState<number | null>(null);
  useEffect(() => {
    if (mode !== "upi") { setSecsLeft(null); return; }
    panelOpenedAt.current = Date.now();
    const TTL = 30 * 60 * 1000;
    const t = setInterval(() => {
      const left = Math.max(0, TTL - (Date.now() - (panelOpenedAt.current ?? Date.now())));
      setSecsLeft(Math.ceil(left / 1000));
      if (left === 0) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  }, [mode]);
  const mins = secsLeft != null ? Math.floor(secsLeft / 60) : 0;
  const secs = secsLeft != null ? secsLeft % 60 : 0;

  // ── open-link notification ────────────────────────────────────────────────
  useEffect(() => {
    if (!p.upi || p.status === "PENDING") return;
    try {
      if (sessionStorage.getItem(`optibill-opened:${p.token}`)) return;
      sessionStorage.setItem(`optibill-opened:${p.token}`, "1");
    } catch { /* private mode */ }
    void fetch(`/api/track/${p.token}/opened`, { method: "POST" }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function send(method: "UPI" | "STORE") {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/track/${p.token}/balance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method }),
      });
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

  // ── auto-confirmed by shop while page was open ────────────────────────────
  if (autoConfirmed || upiPanelAutoConfirmed)
    return (
      <section className="rounded-2xl border-2 border-green-400 bg-green-50 p-5 text-center" aria-label="Balance confirmed">
        <div className="text-5xl">✅</div>
        <p className="mt-2 text-xl font-extrabold text-green-900">Payment confirmed!</p>
        <p className="mt-1 text-sm text-green-800">{p.shopName} has confirmed your balance payment of {formatMoney(p.balance)}.</p>
      </section>
    );

  // ── already told the shop: waiting for confirmation ───────────────────────
  if (p.status === "PENDING") {
    return (
      <section className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4" aria-label="Balance payment">
        <h2 className="text-lg font-bold text-amber-900">💳 Balance Payment — {formatMoney(p.balance)}</h2>
        {p.withDelivery ? (
          <p className="mt-1 text-sm text-amber-900">
            {p.method === "UPI"
              ? "⚠️ Paid together with your delivery. Waiting for the shop to confirm."
              : "You will pay this in cash together with your delivery."}
          </p>
        ) : p.method === "UPI" ? (
          <p className="mt-1 text-sm text-amber-900">
            ⏳ Waiting for the shop to confirm your payment. The page will update automatically.
          </p>
        ) : (
          <p className="mt-1 text-sm font-medium text-green-800">✓ Noted! Please bring {formatMoney(p.balance)} when you pick up your order.</p>
        )}
        {p.method === "UPI" && (
          <p className="mt-1 text-xs text-gray-500">This page checks automatically every few seconds.</p>
        )}
      </section>
    );
  }

  return (
    <section className="rounded-2xl border-2 border-rose-400 bg-gradient-to-br from-rose-50 to-amber-50 p-4 shadow" aria-label="Balance payment">
      <h2 className="text-lg font-extrabold text-rose-900">💳 Balance Payment Due</h2>
      <p className="mt-1 text-3xl font-extrabold text-rose-700">{formatMoney(p.balance)}</p>
      <p className="text-sm text-gray-700">remaining on this bill</p>
      {p.status === "REJECTED" && (
        <p className="mt-2 rounded-lg bg-white/70 px-3 py-2 text-sm text-red-700">
          The shop could not find your earlier UPI payment. Please try again, or pay at the shop.
        </p>
      )}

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
            {/* timer */}
            {secsLeft != null && (
              <div className={`flex items-center justify-between rounded-lg px-3 py-1.5 text-sm font-semibold ${secsLeft < 120 ? "bg-red-100 text-red-700" : "bg-indigo-100 text-indigo-700"}`}>
                <span>Pay within</span>
                <span className="tabular-nums">⏱ {mins}:{String(secs).padStart(2, "0")}</span>
              </div>
            )}

            {/* qrSrc: URL QR → opens this tracking page on the customer's phone.
                Desktop users scan to switch to mobile; mobile users use the app buttons. */}
            <UpiPayPanel
              shopName={p.shopName}
              upiId={p.upi.id}
              qrSrc={`/api/track/${p.token}/qr`}
              amount={p.balance}
              note={upiReference(p.billNo, { balance: true, delivery: false })}
              shopWhatsapp={p.shopWhatsapp}
            />

            {/* confirm button — backup if visibilitychange didn't fire */}
            <div className="rounded-xl border-2 border-green-300 bg-green-50 p-3">
              <p className="mb-1.5 text-sm font-semibold text-green-900">After paying, just come back to this page.</p>
              <p className="mb-2 text-xs text-gray-600">We&apos;ll notify the shop automatically. If nothing happens after a few seconds, tap below:</p>
              <button
                type="button"
                className="btn min-h-[52px] w-full bg-green-600 text-base font-bold text-white hover:bg-green-700 active:scale-95"
                onClick={() => send("UPI")}
                disabled={busy}
              >
                {busy ? "Notifying shop…" : `✅ I paid — notify shop`}
              </button>
              <p className="mt-1.5 text-center text-xs text-gray-500">
                The page checks automatically when you return from your UPI app.
              </p>
            </div>

            <button type="button" className="w-full text-center text-sm text-gray-500 underline" onClick={() => setMode("choose")} disabled={busy}>
              Back
            </button>
          </div>
        )
      )}
      {error && <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </section>
  );
}
