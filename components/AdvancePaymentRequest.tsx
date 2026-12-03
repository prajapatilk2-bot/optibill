"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { rupees } from "@/lib/whatsapp";
import { useToast } from "@/components/Toast";
import { useAppState } from "@/lib/useAppState";

type Phase = "idle" | "pending" | "confirmed" | "expired";
interface Status { status: "pending" | "confirmed" | "expired" | "linked"; amount: number; customerName: string | null }

const POLL_MS = 4_000;

/**
 * New-bill screen, next to the UPI amount: "💬 Request Payment" asks the customer for an ADVANCE on WhatsApp before the bill is saved. The customer pays
 * from /pay/<id>; this asks the server every 4 seconds and shows what happened. (30 minutes, then it expires.)
 */
export default function AdvancePaymentRequest({ sessionKey, phone, name, amount, whatsappConnected, onSent, onConfirmed }: {
  sessionKey: string;
  phone: string;
  name: string;
  amount: number;
  whatsappConnected: boolean;
  onSent: () => void;
  onConfirmed: (amount: number) => void;
}) {
  const toast = useToast();
  const app = useAppState();
  const [phase, setPhase] = useState<Phase>("idle");
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const [paid, setPaid] = useState(0);
  const callback = useRef(onConfirmed);
  callback.current = onConfirmed;

  useEffect(() => {
    if (phase !== "pending") return;
    let stop = false;
    const tick = async () => {
      try {
        const r = await api<Status>(`/api/pending-payment/status?sessionKey=${encodeURIComponent(sessionKey)}`);
        if (stop) return;
        if (r.status === "confirmed" || r.status === "linked") {
          setPaid(r.amount);
          setPhase("confirmed");
          callback.current(r.amount);
          void app.mutate(); // the bell shows "Payment of ₹… received" at once
        } else if (r.status === "expired") setPhase("expired");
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
  if (!(amount > 0) || digits.length < 10) return null;

  async function request() {
    setSending(true);
    try {
      await api("/api/pending-payment", { method: "POST", json: { customerPhone: digits, customerName: name.trim() || undefined, amount, sessionKey } });
      setSentTo(digits);
      setPhase("pending");
      onSent();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mt-2" aria-label="Advance payment request">
      <button
        type="button"
        className="btn min-h-0 h-9 bg-indigo-600 px-3 text-sm text-white hover:bg-indigo-700"
        onClick={request}
        disabled={sending || phase === "confirmed" || !whatsappConnected}
        title={whatsappConnected ? "Send the customer a WhatsApp message to pay this amount now" : "WhatsApp is not connected (Settings → WhatsApp)"}
      >
        {sending ? "Sending…" : "💬 Request Payment"}
      </button>
      {phase === "pending" && (
        <p className="mt-2 flex items-center gap-2 rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-900" role="status">
          <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-indigo-300 border-t-indigo-700" aria-hidden />
          ⏳ Payment request sent to {sentTo}. Waiting for payment...
        </p>
      )}
      {phase === "confirmed" && (
        <p className="mt-2 rounded-lg bg-green-50 px-3 py-2 text-sm font-medium text-green-800" role="status">
          ✅ {rupees(paid)} received! Proceed to save bill.
        </p>
      )}
      {phase === "expired" && (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">⚠ Payment request expired. Customer did not pay.</p>
      )}
    </div>
  );
}
