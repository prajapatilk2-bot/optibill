"use client";

import { useEffect, useState } from "react";
import { buildUpiLinks, isValidUpiId, upiLinkFor, type UpiApp, type UpiPlatform } from "@/lib/upi";

const APPS: { app: Exclude<UpiApp, "other">; label: string; short: string; color: string }[] = [
  { app: "phonepe", label: "PhonePe", short: "PhonePe", color: "bg-[#5f259f]" },
  { app: "gpay", label: "Google Pay", short: "GPay", color: "bg-[#1a73e8]" },
  { app: "paytm", label: "Paytm", short: "Paytm", color: "bg-[#00b9f1]" },
];

/** The platform from the browser (decided after the page loads: the server cannot know). */
export function detectPlatform(): UpiPlatform {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  return isIOS ? "ios" : isAndroid ? "android" : "desktop";
}

/**
 * ONE component for every payment page (the advance /pay/<id>, the balance and delivery payment on /track/<code>): the ways to PAY, and nothing else.
 *  1. [PhonePe] [Google Pay] [Paytm] on Android (intent:// links) and iPhone / iPad (phonepe:// tez:// paytmmp://). A computer has no UPI apps: no buttons there.
 *  2. "Pay with any other UPI app": the customer types THEIR UPI ID, then picks an app. The shop stays the recipient; their ID only goes into the
 *     note (tn=From:<their id>-Bill-<ref>) so the shop can tell who paid.
 *  3. Copy UPI ID.
 * Nothing here ever tells the shop that money arrived: no "I have paid", no timer, no detection of coming back. A payment is recorded only when the
 * SHOP checks its own UPI / bank app and confirms it in OptiBill.
 */
export default function UpiPaymentButtons({ upiId, shopName, amount, refNote, tr, callbackBase }: { upiId: string; shopName: string; amount: number; refNote: string; tr?: string | null; callbackBase?: string | null }) {
  const [platform, setPlatform] = useState<UpiPlatform | null>(null); // null until known: nothing is shown meanwhile
  useEffect(() => setPlatform(detectPlatform()), []);
  const [anyId, setAnyId] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  // Real links (<a href>), not scripted navigations: a tap on a link is the most reliable way to open another app, on iPhones above all.
  // `customer` = the UPI ID the customer typed (goes into the note only; the shop stays the recipient).
  const hrefFor = (app: UpiApp, customer?: string) => upiLinkFor(buildUpiLinks(upiId, shopName, amount, refNote, customer, tr, callbackBase), app, platform ?? "desktop");
  const typed = anyId.trim();
  const typedOk = typed === "" || isValidUpiId(typed);
  const typedTap = (e: React.MouseEvent) => {
    if (!typedOk) {
      e.preventDefault();
      return setError("Enter a valid UPI ID, like name@upi");
    }
    setError("");
  };
  async function copyId() {
    try {
      await navigator.clipboard.writeText(upiId);
    } catch {
      const t = document.createElement("textarea");
      t.value = upiId;
      document.body.appendChild(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const mobile = platform === "android" || platform === "ios";
  return (
    <div className="mb-3 space-y-3" aria-label="UPI payment options">
      {mobile && (
        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">Pay with</p>
          <div className="grid grid-cols-3 gap-2">
            {APPS.map((a) => (
              <a key={a.app} href={hrefFor(a.app)} className={`inline-flex min-h-[48px] items-center justify-center rounded-xl px-2 text-sm font-bold text-white hover:opacity-90 ${a.color}`} aria-label={`Pay with ${a.label}`}>
                {a.label}
              </a>
            ))}
          </div>
        </div>
      )}

      {mobile && (
        <details className="rounded-lg border border-gray-200 text-left" aria-label="Pay with any other UPI app">
          <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold text-gray-800">Pay with any other UPI app</summary>
          <div className="space-y-2 border-t border-gray-100 px-3 py-3">
            <label className="label" htmlFor="any-upi">Your UPI ID (e.g. name@upi)</label>
            <input id="any-upi" className="input" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={anyId} onChange={(e) => setAnyId(e.target.value)} placeholder="Your UPI ID (e.g. name@upi)" />
            <p className="text-xs text-gray-600">The payment still goes to {shopName}. Your UPI ID is only added to the note, so the shop knows it was you.</p>
            {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
            <div className="grid grid-cols-2 gap-2">
              {APPS.map((a) => (
                <a key={a.app} href={typedOk ? hrefFor(a.app, typed || undefined) : "#"} onClick={typedTap} className="btn-secondary min-h-[44px] px-2 text-sm">Open in {a.short}</a>
              ))}
              <a href={typedOk ? hrefFor("other", typed || undefined) : "#"} onClick={typedTap} className="btn-primary min-h-[44px] px-2 text-sm">Open any UPI app</a>
            </div>
          </div>
        </details>
      )}

      {platform !== null && (
        <div>
          <div className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-2 text-left text-sm">
            <span className="min-w-0 break-all"><span className="text-gray-500">Shop UPI ID: </span><b>{upiId}</b></span>
            <button type="button" onClick={copyId} className="shrink-0 rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-100">{copied ? "✓ UPI ID copied" : "Copy UPI ID"}</button>
          </div>
          {!mobile && <p className="mt-1 text-xs text-gray-600">Scan the QR with any UPI app on your phone, or copy the UPI ID.</p>}
          {platform === "ios" && <p className="mt-1 text-xs text-gray-700">If an app does not open: open any UPI app → Scan QR or enter the UPI ID.</p>}
        </div>
      )}
    </div>
  );
}
