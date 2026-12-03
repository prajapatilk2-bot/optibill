"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { rupees } from "@/lib/whatsapp";
import { useToast } from "@/components/Toast";

type Phase = "idle" | "pending" | "verified";
const TTL_MS = 30 * 60_000;

/**
 * New-bill screen, under the UPI amount: "💬 Request Payment" asks the customer for an ADVANCE on WhatsApp before the bill is saved. It sends the
 * request and nothing else: it never opens the QR (that is the separate "Show QR" button).
 * Nothing the customer does is trusted or even looked for. The money is counted only when the SHOP owner has seen it in their own UPI app and taps
 * "✅ I checked my UPI app … Confirm" (POST /api/pending-payment/<id>/shop-verify).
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

  // the request link works for 30 minutes: say so when that is over (the shop can still confirm money that arrived)
  useEffect(() => {
    if (phase !== "pending") return;
    setExpired(false);
    const t = setTimeout(() => setExpired(true), TTL_MS);
    return () => clearTimeout(t);
  }, [phase, asked]);

  const digits = phone.replace(/\D/g, "");

  async function request() {
    if (digits.length < 10) return toast.error("Enter the customer's 10-digit mobile number");
    if (!(amount > 0)) return toast.error("Enter the UPI amount first");
    setSending(true);
    try {
      const r = await api<{ id: string }>("/api/pending-payment", { method: "POST", json: { customerPhone: digits, customerName: name.trim() || undefined, amount, sessionKey } });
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
      {phase !== "verified" && (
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
            ⏳ Payment request sent{sentTo ? ` to ${sentTo}` : ""}. When customer pays, you will get a notification on your PhonePe/GPay app. Then tap below to confirm.
          </p>
          {expired && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">⚠ The payment link has expired (30 minutes). If the money reached your UPI app anyway, you can still confirm it below.</p>}
          <button type="button" className="btn w-full bg-green-700 px-3 text-sm font-semibold text-white hover:bg-green-800 sm:w-auto" onClick={verify} disabled={verifying}>
            {verifying ? "Confirming…" : `✅ I checked my UPI app — ${rupees(asked.amount)} received — Confirm`}
          </button>
        </div>
      )}
      {phase === "verified" && asked && (
        <p className="mt-2 rounded-lg bg-green-50 px-3 py-2 text-sm font-medium text-green-800" role="status">
          ✅ {rupees(asked.amount)} confirmed by you. Proceed to save bill.
        </p>
      )}
    </div>
  );
}
