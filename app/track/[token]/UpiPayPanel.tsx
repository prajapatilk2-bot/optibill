"use client";

import { useEffect, useState } from "react";
import { formatMoney } from "@/lib/format";
import { upiAppLinks, upiLink } from "@/lib/upi";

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
}

/**
 * The UPI payment screen: WHO is being paid first (shop name + UPI ID, so the customer can check it before paying), then the amount
 * breakdown, one QR and one deep link for that exact amount, and how the shop confirms it (they check their own UPI app; no screenshot).
 */
export default function UpiPayPanel({ shopName, upiId, qrImage, amount, note, rows, shopWhatsapp }: UpiPayProps) {
  const [qr, setQr] = useState<string | null>(null);
  const link = upiId && amount != null ? upiLink({ upiId, upiName: shopName, amount, note }) : null;
  const apps = link ? upiAppLinks(link) : null;
  // The named-app buttons are Android intents: they do nothing on iPhones and computers, which get the plain "Other UPI App" link
  // (and the QR). Until the phone is known the buttons are shown (the server renders them too).
  const [android, setAndroid] = useState(true);
  useEffect(() => setAndroid(/android/i.test(navigator.userAgent)), []);
  useEffect(() => {
    let cancelled = false;
    if (!link) return setQr(null);
    import("qrcode").then((m) => (m.default ?? m).toDataURL(link, { margin: 1, width: 416 })).then((url) => !cancelled && setQr(url)).catch(() => !cancelled && setQr(null));
    return () => {
      cancelled = true;
    };
  }, [link]);

  const wa = shopWhatsapp ? `https://wa.me/${shopWhatsapp}` : null;
  const img = link ? qr : qrImage;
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
            <img src={img} alt="UPI QR code" width={208} height={208} className="mx-auto mb-3 h-52 w-52 rounded-lg border border-gray-200 bg-white object-contain" />
          )}
          {apps && (
            <div className="mb-3">
              {android && (
                <>
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">Pay with</p>
                  <div className="grid grid-cols-3 gap-2">
                    <a href={apps.phonepe} className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-[#5f259f] px-2 text-sm font-bold text-white hover:opacity-90">PhonePe</a>
                    <a href={apps.gpay} className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-[#1a73e8] px-2 text-sm font-bold text-white hover:opacity-90">GPay</a>
                    <a href={apps.paytm} className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-[#00b9f1] px-2 text-sm font-bold text-white hover:opacity-90">Paytm</a>
                  </div>
                </>
              )}
              <a href={apps.other} className={android ? "mt-2 inline-block text-xs font-semibold text-gray-600 underline" : "inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-green-600 px-4 text-sm font-bold text-white hover:bg-green-700"}>
                Other UPI App
              </a>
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
