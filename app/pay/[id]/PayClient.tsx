"use client";

import { useEffect, useRef, useState } from "react";
import { formatMoney } from "@/lib/format";
import UpiPayPanel from "@/app/track/[token]/UpiPayPanel";

type State = "missing" | "paid" | "expired" | "open";

const POLL_MS = 3_000; // poll every 3 seconds while waiting (same as shop-side AdvancePaymentRequest)
const TTL_MS = 30 * 60_000; // 30-minute window matches the payment request lifetime

/**
 * The customer-facing payment page: opened by scanning the shop's URL QR, or by tapping the WhatsApp link.
 *
 * TWO paths to confirmation (either one completes the payment):
 *   1. SHOP confirms first  → this page polls /api/pending-payment/<id>/check every 3s and auto-flips to
 *      "Payment received!" the moment the shop confirms (manually or via WhatsApp bank alert). The customer
 *      does not need to tap anything — exactly like a restaurant payment page.
 *   2. CUSTOMER confirms first → customer taps "✅ I paid – tap to confirm" after paying. The shop receives
 *      an instant bell notification and then verifies in their UPI app.
 *
 * The page also shows a countdown timer so the customer knows how long the request is valid.
 */
export default function PayClient(p: {
  id: string;
  state: State;
  shopName: string;
  shopPhone: string | null;
  customerName: string | null;
  amount: number;
  upi: { id: string | null } | null;
  shopWhatsapp: string | null;
  upiReference: string | null;
  confirmedVia?: string | null;
}) {
  // ── confirmed states ────────────────────────────────────────────────────────
  const [autoConfirmed, setAutoConfirmed] = useState(false);           // shop confirmed → page auto-flipped
  const [autoConfirmedVia, setAutoConfirmedVia] = useState<string>(""); // "whatsapp" | "companion" | "manual"
  const [customerDone, setCustomerDone] = useState(false);             // customer tapped confirm button

  // ── customer-confirm button ─────────────────────────────────────────────────
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // ── countdown timer ────────────────────────────────────────────────────────
  const startedAt = useRef(Date.now());
  const [secsLeft, setSecsLeft] = useState(TTL_MS / 1000);
  useEffect(() => {
    if (p.state !== "open") return;
    const t = setInterval(() => {
      const left = Math.max(0, TTL_MS - (Date.now() - startedAt.current));
      setSecsLeft(Math.ceil(left / 1000));
      if (left === 0) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  }, [p.state]);
  const mins = Math.floor(secsLeft / 60);
  const secs = secsLeft % 60;
  const timerLabel = secsLeft > 0 ? `${mins}:${String(secs).padStart(2, "0")}` : "Expired";

  // ── auto-poll: flip page when shop confirms ─────────────────────────────────
  // This is the key behaviour: the customer does NOT need to tap "I paid" if the shop confirms first.
  // After tapping a UPI app and paying, the customer just stays on this page and it auto-updates.
  useEffect(() => {
    if (p.state !== "open") return;
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch(`/api/pending-payment/${p.id}/check`, { cache: "no-store" });
        if (!res.ok || stop) return;
        const data = (await res.json()) as { status: string; amount: number; confirmedVia: string | null };
        if (stop) return;
        if (data.status === "shop_verified" || data.status === "linked") {
          setAutoConfirmedVia(data.confirmedVia || "manual");
          setAutoConfirmed(true);
        }
      } catch {
        /* network hiccup — try again at the next tick */
      }
    };
    const t = setInterval(() => void tick(), POLL_MS);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [p.id, p.state]);

  // ── open-link notification (tells shop "customer opened the link") ──────────
  useEffect(() => {
    if (p.state !== "open") return;
    try {
      if (sessionStorage.getItem(`optibill-opened:${p.id}`)) return;
      sessionStorage.setItem(`optibill-opened:${p.id}`, "1");
    } catch { /* private mode */ }
    void fetch(`/api/pending-payment/${p.id}/opened`, { method: "POST" }).catch(() => {});
  }, [p.id, p.state]);

  // ── visibilitychange: auto-notify shop when customer returns from UPI app ───
  // When the customer taps a "Pay via PhonePe/GPay" button, the browser tab goes hidden.
  // When they finish paying and switch back to the browser, the tab becomes visible again.
  // We detect this return and auto-fire the shop notification — no button tap needed.
  // Works on Android and iOS. The 5-second minimum avoids false triggers (e.g. a quick
  // switch to check the amount in another app without paying).
  const hiddenAtRef = useRef<number | null>(null);
  const autoNotifiedRef = useRef(false);
  useEffect(() => {
    if (p.state !== "open" || !p.upi?.id) return;
    const handleVisibility = () => {
      if (document.hidden) {
        hiddenAtRef.current = Date.now();
      } else if (hiddenAtRef.current != null) {
        const awayMs = Date.now() - hiddenAtRef.current;
        hiddenAtRef.current = null;
        // Away 5 s – 30 min: plausible UPI payment window
        if (awayMs < 5_000 || awayMs > 30 * 60_000) return;
        if (autoNotifiedRef.current) return; // already fired
        autoNotifiedRef.current = true;
        // Check if shop already confirmed (e.g. via SMS auto-detect) before notifying
        void (async () => {
          try {
            const r = await fetch(`/api/pending-payment/${p.id}/check`, { cache: "no-store" });
            if (r.ok) {
              const d = (await r.json()) as { status: string; confirmedVia: string | null };
              if (d.status === "shop_verified" || d.status === "linked") {
                setAutoConfirmedVia(d.confirmedVia || "manual");
                setAutoConfirmed(true);
                return; // already done — skip customer-confirm
              }
            }
          } catch { /* network hiccup */ }
          // Not confirmed yet — auto-send the notification (same path as button tap)
          void confirmPaid();
        })();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  // confirmPaid uses only p.id (stable prop) and state setters (stable refs) — no extra deps needed
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.state, p.id, p.upi?.id]);

  // ── customer confirm button handler ────────────────────────────────────────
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
      setCustomerDone(true);
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const confirmedViaLabel: Record<string, string> = {
    whatsapp: "automatically detected from bank alert",
    companion: "automatically detected from app notification",
    customer: "confirmed by you",
    manual: "confirmed by the shop",
  };

  // ── render: terminal states first ──────────────────────────────────────────
  if (p.state === "missing")
    return (
      <div className="card p-6 text-center">
        <div className="mb-2 text-4xl">🔍</div>
        <p className="font-semibold text-gray-900">Payment request not found</p>
        <p className="mt-1 text-sm text-gray-500">Please check the link you received, or contact the shop.</p>
        {p.shopPhone && <p className="mt-3 text-sm">📞 {p.shopPhone}</p>}
      </div>
    );

  // shop confirmed BEFORE this page load (server-rendered state)
  if (p.state === "paid")
    return (
      <section className="rounded-2xl border-2 border-green-400 bg-green-50 p-5 text-center" aria-label="Payment confirmed">
        <div className="text-4xl">✅</div>
        <p className="mt-1 text-lg font-bold text-green-900">Payment received. Thank you!</p>
        <p className="mt-1 text-sm text-green-700">
          {p.confirmedVia ? confirmedViaLabel[p.confirmedVia] ?? "confirmed" : "confirmed"} — {p.shopName} has recorded your payment of {formatMoney(p.amount)}.
        </p>
      </section>
    );

  // shop confirmed WHILE customer was on this page (auto-detected via polling)
  if (autoConfirmed)
    return (
      <section className="rounded-2xl border-2 border-green-400 bg-green-50 p-5 text-center" aria-label="Payment auto-confirmed">
        <div className="text-5xl">✅</div>
        <p className="mt-2 text-xl font-extrabold text-green-900">Payment confirmed!</p>
        <p className="mt-1 text-sm text-green-800">
          {autoConfirmedVia === "whatsapp" ? "Detected automatically from bank alert." : autoConfirmedVia === "companion" ? "Detected automatically from app notification." : `${p.shopName} has confirmed your payment.`}
        </p>
        <p className="mt-2 text-sm font-semibold text-green-900">{formatMoney(p.amount)} to {p.shopName} — Thank you!</p>
      </section>
    );

  // customer tapped confirm, shop not yet confirmed
  if (customerDone)
    return (
      <section className="rounded-2xl border-2 border-green-400 bg-green-50 p-5 text-center" aria-label="Payment noted">
        <div className="text-4xl">✅</div>
        <p className="mt-1 text-lg font-bold text-green-900">Payment received. Thank you!</p>
        <p className="mt-1 text-sm text-green-900">{p.shopName} has been told you paid {formatMoney(p.amount)} and will verify it in their UPI app.</p>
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

  // ── open: main payment UI ──────────────────────────────────────────────────
  return (
    <section className="rounded-2xl border-2 border-indigo-400 bg-gradient-to-br from-indigo-50 to-white p-4 shadow" aria-label="Payment request">
      {/* header */}
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold text-indigo-900">Payment Request from {p.shopName}</h2>
          {p.customerName && <p className="text-sm text-gray-700">Hi {p.customerName} 👋</p>}
        </div>
        {/* countdown timer — same concept as restaurant/business payment pages */}
        {secsLeft > 0 ? (
          <div className={`shrink-0 rounded-lg px-2.5 py-1 text-sm font-bold tabular-nums ${secsLeft < 120 ? "bg-red-100 text-red-700" : "bg-indigo-100 text-indigo-700"}`} aria-label={`Time remaining: ${timerLabel}`}>
            ⏱ {timerLabel}
          </div>
        ) : (
          <div className="shrink-0 rounded-lg bg-red-100 px-2.5 py-1 text-sm font-bold text-red-700">Expired</div>
        )}
      </div>

      <p className="text-4xl font-extrabold text-indigo-700">{formatMoney(p.amount)}</p>
      <p className="mb-3 text-sm text-gray-600">Advance payment for your order</p>

      {p.upi ? (
        <>
          {/* qrSrc intentionally omitted: customer arrived via URL QR or WhatsApp link, so they're already on mobile.
              The app buttons are what they need; a QR here would just re-open this same page. */}
          <UpiPayPanel
            shopName={p.shopName}
            upiId={p.upi.id}
            tr={p.upiReference}
            amount={p.amount}
            note={`OPTIBILL-ADV-${p.id.slice(-6).toUpperCase()}`}
            shopWhatsapp={p.shopWhatsapp}
          />

          {/* customer confirm button — backup if visibilitychange didn't fire (e.g. iPhone quirks) */}
          <div className="mt-4 rounded-xl border-2 border-green-300 bg-green-50 p-3">
            <p className="mb-1.5 text-sm font-semibold text-green-900">After paying, just come back to this page.</p>
            <p className="mb-2 text-xs text-gray-600">We&apos;ll notify the shop automatically. If nothing happens after a few seconds, tap below:</p>
            <button
              type="button"
              className="btn min-h-[52px] w-full bg-green-600 text-base font-bold text-white hover:bg-green-700 active:scale-95"
              onClick={confirmPaid}
              disabled={busy || secsLeft === 0}
            >
              {busy ? "Notifying shop…" : `✅ I paid — notify shop`}
            </button>
            {error && <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <p className="mt-1.5 text-center text-xs text-gray-500">
              The page checks automatically when you return from your UPI app.
            </p>
          </div>
        </>
      ) : (
        <p className="mt-3 rounded-lg bg-white/70 px-3 py-2 text-sm text-gray-700">
          UPI payment is not set up at the shop. Please pay at the shop{p.shopPhone ? ` or call ${p.shopPhone}` : ""}.
        </p>
      )}
    </section>
  );
}
