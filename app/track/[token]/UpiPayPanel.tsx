"use client";

import { useEffect, useState } from "react";
import { formatMoney } from "@/lib/format";
import { isValidUpiId, upiAppLinks, upiLink } from "@/lib/upi";

export interface UpiPayProps {
  shopName: string;
  /** null = the shop only has its own QR image (no UPI ID): no amount in the QR, no deep link */
  upiId: string | null;
  qrImage: string | null;
  /** how much to pay; null = not known yet (e.g. the distance has not been entered) */
  amount: number | null;
  /** the UPI note (tn=): what the shop looks for in their UPI app, e.g. OPTIBILL-<bill>-BALANCE */
  note: string;
  /** the parts of the amount, shown as a breakdown when there is more than one */
  rows?: { label: string; amount: number }[];
  shopWhatsapp: string | null;
  /** called when the customer says "Yes, I paid" after coming back from their UPI app (submits their payment note to the shop) */
  onConfirmPaid?: () => void;
  /** called when a pay button is tapped, with which app (the /pay page remembers it for the shop) */
  onPayTap?: (app: "phonepe" | "gpay" | "paytm" | "other") => void;
}

/**
 * The UPI payment screen: WHO is being paid first (shop name + UPI ID, so the customer can check it before paying), then the amount
 * breakdown, one QR and one deep link for that exact amount, and how the shop confirms it (they check their own UPI app; no screenshot).
 */
export default function UpiPayPanel({ shopName, upiId, qrImage, amount, note, rows, shopWhatsapp, onConfirmPaid, onPayTap }: UpiPayProps) {
  const [qr, setQr] = useState<string | null>(null);
  const link = upiId && amount != null ? upiLink({ upiId, upiName: shopName, amount, note }) : null;
  const apps = link ? upiAppLinks(link) : null;
  // The named-app buttons are Android intents: they do nothing on iPhones and computers, which get the plain "Other UPI App" link
  // (and the QR). Until the phone is known the buttons are shown (the server renders them too).
  const [android, setAndroid] = useState(true);
  // iPhones / iPads: the app-specific links do not work there, so they are not shown at all: the customer copies the UPI ID or scans the QR
  const [ios, setIos] = useState(false);
  useEffect(() => {
    const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    setIos(isIOS);
    setAndroid(!isIOS && /android/i.test(navigator.userAgent));
  }, []);
  // Coming back from the UPI app: tapping a pay link notes the time; when this page is visible again a few seconds later, ask "Did you pay?"
  const LEFT = `optibill-upi-left:${note}`;
  const [returned, setReturned] = useState(false);
  const markLeft = () => {
    try {
      sessionStorage.setItem(LEFT, String(Date.now()));
    } catch {
      /* private mode: no prompt */
    }
  };
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== "visible") return;
      try {
        const at = Number(sessionStorage.getItem(LEFT));
        if (at && Date.now() - at > 2500) setReturned(true);
      } catch {
        /* ignore */
      }
    };
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
    };
  }, [LEFT]);
  const dismissReturn = () => {
    setReturned(false);
    try {
      sessionStorage.removeItem(LEFT);
    } catch {
      /* ignore */
    }
  };
  const [copied, setCopied] = useState(false);
  async function copyId() {
    if (!upiId) return;
    try {
      await navigator.clipboard.writeText(upiId);
    } catch {
      // older browsers: select a temporary field and copy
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
  // "Pay with any UPI app": the customer types their own UPI ID, then a plain upi:// link (the phone's own app chooser) opens for the shop's payment
  const [anyId, setAnyId] = useState("");
  const [anyError, setAnyError] = useState("");
  useEffect(() => {
    let cancelled = false;
    if (!link) return setQr(null);
    import("qrcode").then((m) => (m.default ?? m).toDataURL(link, { margin: 1, width: 416 })).then((url) => !cancelled && setQr(url)).catch(() => !cancelled && setQr(null));
    return () => {
      cancelled = true;
    };
  }, [link]);

  const wa = shopWhatsapp ? `https://wa.me/${shopWhatsapp}` : null;
  const img = link ? qr || qrImage : qrImage;
  function openAnyApp(e: React.FormEvent) {
    e.preventDefault();
    if (!link || !upiId) return;
    if (!isValidUpiId(anyId.trim())) return setAnyError("Enter a valid UPI ID, like name@upi");
    setAnyError("");
    markLeft();
    onPayTap?.("other");
    window.location.href = link; // upi://pay?pa=<shop>&pn=<shop name>&am=<amount>&cu=INR&tn=<reference>: any UPI app can take it
  }
  return (
    <div className="rounded-xl border border-gray-200 p-3 text-center">
      {amount == null ? (
        <p className="text-sm text-gray-600">Enter the distance above to see the amount to pay.</p>
      ) : (
        <>
          {/* Who the money goes to, BEFORE the QR / button: the customer checks it is the shop they ordered from */}
          <div className="mb-3 rounded-lg border-2 border-green-600 bg-green-50 px-3 py-2 text-left">
            <p className="text-base font-extrabold text-green-900">✅ Paying to: {shopName}</p>
            {upiId && <p className="text-base font-extrabold text-green-900">UPI ID: <span className="break-all">{upiId}</span></p>}
            <p className="mt-0.5 text-xs text-green-800">Check that this is the shop you ordered from before you pay.</p>
          </div>
          {rows && rows.length > 1 && (
            <dl className="mb-3 space-y-1 rounded-lg bg-gray-50 px-3 py-2 text-left text-sm">
              {rows.map((r) => (
                <div key={r.label} className="flex justify-between gap-3">
                  <dt className="text-gray-600">{r.label}</dt>
                  <dd className="font-medium text-gray-900">{formatMoney(r.amount)}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-3 border-t border-gray-200 pt-1 text-base">
                <dt className="font-bold text-gray-900">Total to pay</dt>
                <dd className="font-extrabold text-indigo-700">{formatMoney(amount)}</dd>
              </div>
            </dl>
          )}
          {img && (
            // eslint-disable-next-line @next/next/no-img-element
            <div className="mb-3">
              <img src={img} alt="UPI QR code" width={200} height={200} className="mx-auto h-[200px] w-[200px] rounded-lg border border-gray-200 bg-white object-contain" />
              {ios && <p className="mt-1 text-sm font-semibold text-gray-800">Scan to Pay</p>}
            </div>
          )}
          {ios && upiId && (
            <div className="mb-3">
              <button type="button" onClick={copyId} className="inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-green-600 px-4 text-sm font-bold text-white hover:bg-green-700">
                {copied ? "✓ UPI ID copied" : "Copy UPI ID"}
              </button>
              <p className="mt-2 text-xs text-gray-700">Open any UPI app → Scan QR or enter UPI ID manually</p>
            </div>
          )}
          {apps && !ios && (
            <div className="mb-3">
              {android && (
                <>
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">Pay with</p>
                  <div className="grid grid-cols-3 gap-2">
                    <a href={apps.phonepe} onClick={() => { markLeft(); onPayTap?.("phonepe"); }} className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-[#5f259f] px-2 text-sm font-bold text-white hover:opacity-90">PhonePe</a>
                    <a href={apps.gpay} onClick={() => { markLeft(); onPayTap?.("gpay"); }} className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-[#1a73e8] px-2 text-sm font-bold text-white hover:opacity-90">GPay</a>
                    <a href={apps.paytm} onClick={() => { markLeft(); onPayTap?.("paytm"); }} className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-[#00b9f1] px-2 text-sm font-bold text-white hover:opacity-90">Paytm</a>
                  </div>
                </>
              )}
              <a href={apps.other} onClick={() => { markLeft(); onPayTap?.("other"); }} className={android ? "mt-2 inline-block text-xs font-semibold text-gray-600 underline" : "inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-green-600 px-4 text-sm font-bold text-white hover:bg-green-700"}>
                Other UPI App
              </a>
            </div>
          )}
          {apps && !ios && upiId && (
            <details className="mb-3 rounded-lg border border-gray-200 text-left" aria-label="Pay with any UPI app">
              <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold text-gray-800">Pay with any UPI app</summary>
              <div className="space-y-2 border-t border-gray-100 px-3 py-3">
                <form onSubmit={openAnyApp} className="space-y-2">
                  <label className="label" htmlFor="any-upi">Your UPI ID (e.g. name@upi)</label>
                  <input id="any-upi" className="input" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={anyId} onChange={(e) => setAnyId(e.target.value)} placeholder="name@upi" />
                  {anyError && <p role="alert" className="text-xs text-red-600">{anyError}</p>}
                  <button type="submit" className="btn-primary min-h-[44px] w-full">Generate Payment Link</button>
                </form>
                <div className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-2 text-sm">
                  <span className="min-w-0 break-all"><span className="text-gray-500">Shop UPI ID: </span><b>{upiId}</b></span>
                  <button type="button" onClick={copyId} className="shrink-0 rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-100">{copied ? "✓ Copied" : "Copy"}</button>
                </div>
              </div>
            </details>
          )}
          {returned && (
            <div className="mb-3 rounded-lg border-2 border-indigo-400 bg-indigo-50 px-3 py-3 text-left" role="alertdialog" aria-label="Payment confirmation">
              <p className="font-bold text-indigo-900">Welcome back! Did you complete the payment of {formatMoney(amount)}?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {onConfirmPaid && (
                  <button type="button" className="btn-primary min-h-[44px]" onClick={() => { dismissReturn(); onConfirmPaid(); }}>✅ Yes, I paid</button>
                )}
                <button type="button" className="btn-secondary min-h-[44px]" onClick={dismissReturn}>{onConfirmPaid ? "No, not yet" : "OK"}</button>
              </div>
              <p className="mt-1 text-xs text-indigo-800">The shop confirms it after checking their UPI app.</p>
            </div>
          )}
          <p className="text-sm font-medium text-gray-800">Scan QR or click to pay {formatMoney(amount)} via UPI</p>
          <p className="mt-1 text-xs text-gray-600">The shop will verify your payment automatically in their UPI app.</p>
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-sm font-semibold text-green-700 underline">
              💬 Questions? WhatsApp the shop{shopWhatsapp ? ` (+${shopWhatsapp})` : ""}
            </a>
          )}
        </>
      )}
    </div>
  );
}
