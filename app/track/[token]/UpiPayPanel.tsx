"use client";

import { useEffect, useState } from "react";
import { formatMoney } from "@/lib/format";
import { upiLink } from "@/lib/upi";
import UpiPaymentButtons from "@/components/UpiPaymentButtons";

export interface UpiPayProps {
  shopName: string;
  /** null = no UPI ID: nothing to pay to (the page then shows no UPI options) */
  upiId: string | null;
  /** how much to pay; null = not known yet (e.g. the distance has not been entered) */
  amount: number | null;
  /** the UPI note (tn=): what the shop looks for in their UPI app, e.g. OPTIBILL-<bill>-BALANCE */
  note: string;
  /** the parts of the amount, shown as a breakdown when there is more than one */
  rows?: { label: string; amount: number }[];
  shopWhatsapp: string | null;
  /** the QR is an <img> of this address: the SERVER draws it fresh on every load (never stored, never cached, 410 once it is paid or expired). Without it the QR is drawn in the browser from the link (delivery form only: its amount depends on what the customer types) */
  qrSrc?: string;
  /** the payment's own transaction reference, sent to the UPI app as tr= */
  tr?: string | null;
  /** this site's address: with tr it adds the url= alert callback to the app links */
  callbackBase?: string | null;
}

/**
 * The UPI payment screen: WHO is being paid first (shop name + UPI ID, so the customer can check it before paying), then the amount
 * breakdown, one QR and one deep link for that exact amount, and how the shop confirms it (they check their own UPI app; no screenshot).
 */
export default function UpiPayPanel({ shopName, upiId, amount, note, rows, shopWhatsapp, qrSrc, tr, callbackBase }: UpiPayProps) {
  const [qr, setQr] = useState<string | null>(null);
  const link = upiId && amount != null ? upiLink({ upiId, upiName: shopName, amount, note }) : null;
  // iPhone / iPad: the QR gets a "Scan to Pay" caption (the buttons themselves are in UpiPaymentButtons)
  const [ios, setIos] = useState(false);
  useEffect(() => setIos(/iPhone|iPad|iPod/i.test(navigator.userAgent)), []);
  useEffect(() => {
    let cancelled = false;
    if (!link || qrSrc) return setQr(null); // a server-drawn QR needs no browser copy
    import("qrcode").then((m) => (m.default ?? m).toDataURL(link, { margin: 1, width: 416 })).then((url) => !cancelled && setQr(url)).catch(() => !cancelled && setQr(null));
    return () => {
      cancelled = true;
    };
  }, [link]);

  const wa = shopWhatsapp ? `https://wa.me/${shopWhatsapp}` : null;
  const [qrGone, setQrGone] = useState(false); // the server said 410 / error: no QR (the payment is over)
  const img = qrSrc ? (qrGone ? null : qrSrc) : link ? qr : null;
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
              <img src={img} onError={qrSrc ? () => setQrGone(true) : undefined} alt="UPI QR code" width={200} height={200} className="mx-auto h-[200px] w-[200px] rounded-lg border border-gray-200 bg-white object-contain" />
              {ios && <p className="mt-1 text-sm font-semibold text-gray-800">Scan to Pay</p>}
            </div>
          )}
          {upiId && link && (
            <UpiPaymentButtons upiId={upiId} shopName={shopName} amount={amount} refNote={note} tr={tr} callbackBase={callbackBase} />
          )}
          {/* The page only shows HOW to pay. It never asks "did you pay?" and never reports anything: the shop sees the money in its own UPI app and confirms it. */}
          <div className="rounded-lg bg-gray-50 px-3 py-2 text-left text-sm text-gray-800" aria-label="After you pay">
            <p className="font-bold">Pay {formatMoney(amount)} to {shopName}</p>
            {upiId && <p className="font-semibold">UPI ID: <span className="break-all">{upiId}</span></p>}
            <p className="mt-1 text-gray-700">After paying, your payment will appear in the shop&apos;s UPI app. The shop will confirm and update your bill.</p>
          </div>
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
