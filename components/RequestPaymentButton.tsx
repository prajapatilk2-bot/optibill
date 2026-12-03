"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useToast } from "@/components/Toast";
import { useWhatsappStatus } from "@/lib/useWhatsappStatus";
import type { Bill } from "@/lib/types";

/** Shown only when this bill has a balance, the customer has a phone number and WhatsApp is connected. */
export function canRequestPayment(bill: Pick<Bill, "type" | "amountDue" | "customerMobile" | "customerDeleted">, whatsappStatus: string | undefined): boolean {
  return bill.type !== "QUOTATION" && bill.amountDue > 0 && !!bill.customerMobile && !bill.customerDeleted && whatsappStatus === "connected";
}

/** "💬 Request Payment on WhatsApp": sends the tracking link with every payment option. */
export default function RequestPaymentButton({ bill, className = "btn bg-green-700 text-white hover:bg-green-800" }: { bill: Bill; className?: string }) {
  const toast = useToast();
  const { status } = useWhatsappStatus();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  if (!canRequestPayment(bill, status)) return null;
  async function send() {
    setBusy(true);
    try {
      await api(`/api/bills/${bill.id}/send-payment-request`, { method: "POST" });
      setSent(true);
      toast.success("✓ Payment request sent on WhatsApp");
    } catch (e) {
      toast.error((e as Error).message || "WhatsApp not connected. Please check Settings.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <button type="button" className={className} onClick={send} disabled={busy} aria-label="Request Payment on WhatsApp">
      {busy ? (
        <span className="inline-flex items-center gap-2"><span className="h-4 w-4 animate-spin rounded-full border-2 border-white/60 border-t-white" aria-hidden />Sending…</span>
      ) : sent ? (
        "✓ Payment request sent"
      ) : (
        "💬 Request Payment on WhatsApp"
      )}
    </button>
  );
}
