"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { rupees } from "@/lib/whatsapp";
import { useToast } from "@/components/Toast";

type Phase = "idle" | "pending" | "verified" | "auto";
const POLL_MS = 3_000;
/** what the shop is told, by who confirmed it (the server decides; a customer can never set it) */
const HOW: Record<string, string> = { whatsapp: "detected from bank alert on WhatsApp", companion: "detected from app notification", customer: "confirmed by customer" };
const TTL_MS = 30 * 60_000;

/**
 * New-bill screen, under the UPI amount: "💬 Request Payment" asks the customer for an ADVANCE on WhatsApp before the bill is saved. It sends the
 * request and nothing else: it never opens the QR (that is the separate "Show QR" button).
 * Nothing the customer does is trusted or even looked for. The money is counted only when the SHOP says so:
 *  - automatically, when the shop's OWN phone (the OptiBill Companion app) reports a "money received" notification for exactly this amount: this screen
 *    asks the server every 3 seconds and shows "auto-detected from <app> notification", or
 *  - by hand: the shop owner has seen it in their UPI app and taps "✅ I checked my UPI app … Confirm" (POST /api/pending-payment/<id>/shop-verify).
 */
export default function AdvancePaymentRequest({ phone, name, amount, sessionKey, whatsappConnected, onSent, onVerified }: {
  sessionKey: string;
  phone: string;
  name: string;
  amount: number;
  whatsappConnected: boolean;
  onSent: () => void;
  onVerified: (amount: number) => void;
}) {
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>("idle");
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const [asked, setAsked] = useState<{ id: string; amount: number } | null>(null);
  const [expired, setExpired] = useState(false);
  const [how, setHow] = useState<string>("");
  const [appReturned, setAppReturned] = useState(false); // a UPI app opened the url= callback: only a hint, nothing is confirmed
  const [qrGone, setQrGone] = useState(false);

  // the request link works for 30 minutes: say so when that is over (the shop can still confirm money that arrived)
  useEffect(() => {
    if (phase !== "pending") return;
    setExpired(false);
    const t = setTimeout(() => setExpired(true), TTL_MS);
    return () => clearTimeout(t);
  }, [phase, asked]);

  // while waiting: is it verified yet? (by the Companion app on the shop's phone, or by the shop in another tab)
  useEffect(() => {
    if (phase !== "pending") return;
    let stop = false;
    const tick = async () => {
      try {
        const r = await api<{ status: string; amount: number; confirmedVia: string | null; appReturned: boolean }>(`/api/pending-payment/status?sessionKey=${encodeURIComponent(sessionKey)}`);
        if (stop) return;
        if (r.appReturned) setAppReturned(true);
        if (r.status !== "shop_verified" && r.status !== "linked") return;
        const auto = r.confirmedVia === "whatsapp" || r.confirmedVia === "companion" || r.confirmedVia === "customer" ? r.confirmedVia : "";
        setHow(auto ? HOW[auto] : "");
        setPhase(auto ? "auto" : "verified");
        onVerified(r.amount);
      } catch {
        /* tried again at the next tick */
      }
    };
    const t = setInterval(() => void tick(), POLL_MS);
    return () => {
      stop = true;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, sessionKey]);

  const digits = phone.replace(/\D/g, "");

  async function request() {
    if (digits.length < 10) return toast.error("Enter the customer's 10-digit mobile number");
    if (!(amount > 0)) return toast.error("Enter the UPI amount first");
    setSending(true);
    try {
      const r = await api<{ id: string }>("/api/pending-payment", { method: "POST", json: { customerPhone: digits, customerName: name.trim() || undefined, amount, sessionKey } });
      setQrGone(false);
      setAsked({ id: r.id, amount });
      setSentTo(digits);
      setPhase("pending");
      onSent();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  /** Forget the confirmation (the bill changed, or it was clicked by mistake): the screen goes back to "Request Payment". Money already received stays as the customer paid it; only the UPI box of this bill decides what is saved. */
  function reset() {
    setPhase("idle");
    setAsked(null);
    setHow("");
    setExpired(false);
    setAppReturned(false);
    setQrGone(false);
  }

  async function verify() {
    if (!asked) return;
    setVerifying(true);
    try {
      await api(`/api/pending-payment/${asked.id}/shop-verify`, { method: "POST" });
      setPhase("verified");
      onVerified(asked.amount);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setVerifying(false);
    }
  }

  if (!(amount > 0) && phase === "idle") return null;
  if (digits.length < 10 && phase === "idle") return null;

  return (
    <div className="mt-2" aria-label="Advance payment request">
      {phase !== "verified" && phase !== "auto" && (
        <button
          type="button"
          className="btn min-h-0 h-9 bg-indigo-600 px-3 text-sm text-white hover:bg-indigo-700"
          onClick={request}
          disabled={sending || !whatsappConnected}
          title={whatsappConnected ? "Send the customer a WhatsApp message to pay this amount now" : "WhatsApp is not connected (Settings → WhatsApp)"}
        >
          {sending ? (
            <span className="inline-flex items-center gap-2"><span className="h-4 w-4 animate-spin rounded-full border-2 border-white/60 border-t-white" aria-hidden />Sending…</span>
          ) : (
            "💬 Request Payment"
          )}
        </button>
      )}
      {phase === "pending" && asked && (
        <div className="mt-2 space-y-2" role="status">
          <p className="rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-900">
            ⏳ Payment request sent{sentTo ? ` to ${sentTo}` : ""}. Ask the customer to scan the QR below or open the WhatsApp link. After they pay, they tap &quot;✅ I Paid&quot; and you get a bell notification — then confirm here.
          </p>
          {/* URL QR — scanning this opens the /pay/<id> page in the customer's browser (NOT a UPI app directly).
              The /pay page shows PhonePe / GPay / Paytm buttons and — after paying — a "✅ I Paid" confirm button.
              When the customer taps confirm, the shop gets an instant bell notification.
              This is how the confirmation is internally linked to this exact payment request. */}
          {!expired && !qrGone && (
            <div className="rounded-lg border-2 border-indigo-200 bg-white p-3 text-center sm:inline-block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/pending-payment/${asked.id}/qr`} onError={() => setQrGone(true)} alt="Payment page QR for this request" width={180} height={180} className="mx-auto h-[180px] w-[180px]" />
              <p className="mt-1 text-xs font-semibold text-indigo-700">📱 Customer scans this → opens payment page → pays → taps confirm</p>
              <p className="text-xs text-gray-500">or send the WhatsApp link (above)</p>
            </div>
          )}
          {appReturned && (
            <p className="rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900" role="alert">
              👀 Customer&apos;s UPI app may have returned — check your UPI app and confirm
            </p>
          )}
          {expired && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">⚠ The payment link has expired (30 minutes). If the money reached your UPI app anyway, you can still confirm it below.</p>}
          <button type="button" className={`btn w-full bg-green-700 px-3 text-sm font-semibold text-white hover:bg-green-800 sm:w-auto ${appReturned ? "animate-pulse ring-4 ring-amber-400" : ""}`} onClick={verify} disabled={verifying}>
            {verifying ? "Confirming…" : `✅ I checked my UPI app — ${rupees(asked.amount)} received — Confirm`}
          </button>
        </div>
      )}
      {(phase === "auto" || phase === "verified") && asked && (
        <div className="mt-2 space-y-2">
          {amount === asked.amount ? (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-green-50 px-3 py-2 text-sm font-medium text-green-800" role="status">
              <span>✅ {rupees(asked.amount)} {phase === "auto" ? how || "detected automatically" : "confirmed manually"}. Proceed to save bill.</span>
              <button type="button" className="text-xs font-normal text-green-900 underline" onClick={reset}>Change / ask again</button>
            </p>
          ) : (
            // the bill or the UPI amount was changed after the confirmation: do not leave a green tick for money that no longer matches
            <div className="rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="alert">
              <p className="font-semibold">
                ⚠ {rupees(asked.amount)} was confirmed, but the UPI amount on this bill is now {amount > 0 ? rupees(amount) : "₹0"}.
              </p>
              <p className="mt-0.5 text-xs">Set the UPI amount back to {rupees(asked.amount)}, or ask the customer again for the new amount.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {amount > 0 && (
                  <button type="button" className="btn min-h-0 h-9 bg-indigo-600 px-3 text-sm text-white hover:bg-indigo-700" onClick={reset}>
                    Ask for {rupees(amount)}
                  </button>
                )}
                <button type="button" className="btn-secondary min-h-0 h-9 px-3 text-sm" onClick={reset}>Clear confirmation</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
