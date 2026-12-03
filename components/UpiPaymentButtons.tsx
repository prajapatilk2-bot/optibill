"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { buildUpiLinks, isValidUpiId, upiLinkFor, type UpiApp, type UpiPlatform } from "@/lib/upi";

const AWAY_MS = 4_000; // away from this page at least this long = they were in their UPI app
const COUNTDOWN = 5;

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
 * ONE component for every payment page (the advance /pay/<id>, the balance and delivery payment on /track/<code>):
 *  1. [PhonePe] [Google Pay] [Paytm] on Android (intent:// links) and iPhone / iPad (phonepe:// tez:// paytmmp://). A computer has no UPI apps: no buttons there.
 *  2. "Pay with any other UPI app": the customer types THEIR UPI ID, then picks an app. The shop stays the recipient; their ID only goes into the
 *     note (tn=From:<their id>-Bill-<ref>) so the shop can tell who paid.
 *  3. Auto-detect: when a button is tapped the time is noted; when the page is visible again after 4+ seconds, a 5-second "Verifying your payment..."
 *     countdown starts and then `onConfirmPaid` is called by itself ("✕ I did not pay - Cancel" stops it). No UPI app can tell a web page the
 *     result, so this is the "they went to pay and came back" signal; the shop still checks its own UPI app.
 */
export default function UpiPaymentButtons({ upiId, shopName, amount, refNote, onConfirmPaid, onPayTap }: {
  upiId: string;
  shopName: string;
  amount: number;
  /** the note the shop looks for, e.g. OPTIBILL-<bill>-BALANCE */
  refNote: string;
  onConfirmPaid?: () => void | Promise<void>;
  onPayTap?: (app: UpiApp) => void;
}) {
  const [platform, setPlatform] = useState<UpiPlatform | null>(null); // null until known: nothing is shown meanwhile
  useEffect(() => setPlatform(detectPlatform()), []);
  const [anyId, setAnyId] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  // ---- "they opened an app": remembered in sessionStorage too, because a phone may reload this page when the customer comes back
  const KEY = `optibill-upi-open:${refNote}`;
  const opened = useRef<{ at: number; app: UpiApp } | null>(null);
  const [count, setCount] = useState<number | null>(null); // the countdown (5..1); null = not running
  const fired = useRef(false);

  const markOpened = useCallback((app: UpiApp) => {
    opened.current = { at: Date.now(), app };
    try {
      sessionStorage.setItem(KEY, JSON.stringify(opened.current));
    } catch {
      /* private mode */
    }
  }, [KEY]);
  const reset = useCallback(() => {
    opened.current = null;
    fired.current = false;
    setCount(null);
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  }, [KEY]);

  useEffect(() => {
    if (!platform || platform === "desktop" || count !== null) return;
    try {
      const raw = sessionStorage.getItem(KEY);
      if (raw && !opened.current) opened.current = JSON.parse(raw);
    } catch {
      /* ignore */
    }
    const check = () => {
      if (document.visibilityState !== "visible" || !opened.current) return;
      if (Date.now() - opened.current.at > AWAY_MS) {
        remove(); // one start only
        setCount(COUNTDOWN);
      }
    };
    const remove = () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("focus", check);
    };
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    window.addEventListener("focus", check);
    return remove;
  }, [platform, count, KEY]);

  useEffect(() => {
    if (count === null) return;
    if (count <= 0) {
      if (!fired.current) {
        fired.current = true;
        reset();
        void onConfirmPaid?.();
      }
      return;
    }
    const t = setTimeout(() => setCount((c) => (c === null ? c : c - 1)), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  // Real links (<a href>), not scripted navigations: a tap on a link is the most reliable way to open another app, on iPhones above all.
  // `customer` = the UPI ID the customer typed (goes into the note only; the shop stays the recipient).
  const hrefFor = (app: UpiApp, customer?: string) => upiLinkFor(buildUpiLinks(upiId, shopName, amount, refNote, customer), app, platform ?? "desktop");
  const tapped = (app: UpiApp) => {
    markOpened(app);
    onPayTap?.(app);
  };
  const typed = anyId.trim();
  const typedOk = typed === "" || isValidUpiId(typed);
  const typedTap = (app: UpiApp) => (e: React.MouseEvent) => {
    if (!typedOk) {
      e.preventDefault();
      return setError("Enter a valid UPI ID, like name@upi");
    }
    setError("");
    tapped(app);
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
              <a key={a.app} href={hrefFor(a.app)} onClick={() => tapped(a.app)} className={`inline-flex min-h-[48px] items-center justify-center rounded-xl px-2 text-sm font-bold text-white hover:opacity-90 ${a.color}`} aria-label={`Pay with ${a.label}`}>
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
                <a key={a.app} href={typedOk ? hrefFor(a.app, typed || undefined) : "#"} onClick={typedTap(a.app)} className="btn-secondary min-h-[44px] px-2 text-sm">Open in {a.short}</a>
              ))}
              <a href={typedOk ? hrefFor("other", typed || undefined) : "#"} onClick={typedTap("other")} className="btn-primary min-h-[44px] px-2 text-sm">Open any UPI app</a>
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

      {count !== null && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" role="alertdialog" aria-modal="true" aria-label="Verifying your payment">
          <div className="w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-xl">
            <p className="text-lg font-bold text-gray-900">Verifying your payment...</p>
            <p className="mt-3 text-sm text-gray-700">Confirming in</p>
            <p className="my-1 text-5xl font-extrabold tabular-nums text-indigo-700" aria-live="polite">{Math.max(count, 1)}</p>
            <p className="text-sm text-gray-700">seconds</p>
            <button type="button" className="btn-secondary mt-4 min-h-[44px] w-full" onClick={reset}>✕ I did not pay - Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
