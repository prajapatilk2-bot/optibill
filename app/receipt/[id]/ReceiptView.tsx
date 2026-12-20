"use client";

import { useEffect, useRef } from "react";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import { trackingUrl } from "@/lib/trackingUrl";
import { PAYMENT_STATUS_LABELS, paidLabel, readPayments, type PaymentStatus } from "@/lib/payments";
import { billAmounts } from "@/lib/discount";
import { billHasGst, gstBreakdown } from "@/lib/gst";
import { isOfferItem, offerLabel, orderWithOffers } from "@/lib/offerItems";
import { itemPriceView } from "@/lib/itemPrice";
import { pathUnderDescription } from "@/lib/categoryPath";
import type { Bill, ShopInfo } from "@/lib/types";

// 80mm roll paper: page is 80mm wide with 4mm margins -> 72mm printable.
// NOTE: "size: 80mm auto" is not valid CSS in Chrome/Edge (the whole rule is ignored there), so fitPaper() below
// also sets an exact "80mm <receipt height>" page size at print time. The rules here are the standard fallback.
const CSS = `
@page { size: 80mm auto; margin: 4mm; }
@page receipt { size: 80mm auto; margin: 4mm; }
html, body { margin: 0; padding: 0; }
body { background: #e5e7eb; }
.receipt-page { page: receipt; }
.receipt {
  width: 80mm; max-width: 100%; margin: 16px auto; padding: 4mm; box-sizing: border-box;
  background: #fff; color: #000; box-shadow: 0 1px 6px rgba(0,0,0,.25);
  font-family: "Courier New", ui-monospace, Menlo, monospace; font-size: 12px; line-height: 1.35;
}
.receipt .center { text-align: center; }
.receipt .row { display: flex; justify-content: space-between; gap: 8px; }
.receipt .row > span:last-child { text-align: right; white-space: nowrap; }
.receipt .dash { border-top: 1px dashed #000; margin: 6px 0; }
.receipt .shop { font-size: 16px; font-weight: 700; margin-top: 2px; }
.receipt .small { font-size: 10px; }
.receipt .item-name { font-weight: 700; word-break: break-word; }
.receipt .total { font-size: 18px; font-weight: 700; }
.receipt .due { font-size: 14px; font-weight: 700; }
.receipt .logo { display: block; margin: 0 auto; max-height: 14mm; max-width: 40mm; object-fit: contain; filter: grayscale(1) contrast(1.3); }
.receipt .link { word-break: break-all; }
.toolbar { display: flex; gap: 8px; justify-content: center; padding: 12px; font-family: system-ui, sans-serif; }
.toolbar button { min-height: 44px; padding: 0 18px; border-radius: 8px; border: 1px solid #9ca3af; background: #fff; font-size: 15px; cursor: pointer; }
.toolbar button.primary { background: #4f46e5; color: #fff; border-color: #4f46e5; }
@media print {
  body { background: #fff !important; }
  .toolbar { display: none !important; }
  .receipt { width: auto; margin: 0; padding: 0; box-shadow: none; }
}
`;

/** Make the paper exactly as long as the receipt (so roll printers don't feed a full page). */
function fitPaper(el: HTMLElement | null) {
  if (!el) return;
  // The on-screen box is 80mm wide with 4mm padding, i.e. the same text width as the printed 72mm area,
  // so its height (padding included) equals the page height needed (content + 2 x 4mm margins).
  const mm = (el.getBoundingClientRect().height * 25.4) / 96;
  let tag = document.getElementById("receipt-paper") as HTMLStyleElement | null;
  if (!tag) {
    tag = document.createElement("style");
    tag.id = "receipt-paper";
    document.head.appendChild(tag);
  }
  tag.textContent = `@page { size: 80mm ${Math.ceil(mm + 3)}mm; margin: 4mm; }`;
}

export default function ReceiptView({ bill, shop }: { bill: Bill; shop: ShopInfo }) {
  const printed = useRef(false);
  const receiptRef = useRef<HTMLDivElement>(null);
  const printNow = () => {
    fitPaper(receiptRef.current);
    window.print();
  };
  const payments = readPayments(bill.payments);
  const link = trackingUrl(bill.trackingToken);
  const a = billAmounts(bill);
  const gst = gstBreakdown(bill.items ?? [], bill.total);

  // Open the print dialog once the logo (if any) has loaded.
  useEffect(() => {
    if (printed.current) return;
    printed.current = true;
    const go = () => {
      setTimeout(printNow, 250);
    };
    if (!shop.logo) {
      go();
      return;
    }
    const img = new Image();
    img.onload = img.onerror = go;
    img.src = shop.logo;
  }, [shop.logo]);

  return (
    <div className="receipt-page">
      <style>{CSS}</style>

      <div className="toolbar">
        <button className="primary" onClick={printNow}>🖨️ Print</button>
        <button onClick={() => window.close()}>Close</button>
      </div>

      <div className="receipt" ref={receiptRef}>
        {/* Header */}
        <div className="center">
          {shop.logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="logo" src={shop.logo} alt="" />
          )}
          <div className="shop">{shop.shopName}</div>
          {shop.tagline && <div className="small">{shop.tagline}</div>}
          {shop.address && <div className="small" style={{ whiteSpace: "pre-line" }}>{shop.address}</div>}
          {shop.phone && <div className="small">Ph: {shop.phone}</div>}
          {shop.gstNumber && <div className="small">GSTIN: {shop.gstNumber}</div>}
        </div>
        <div className="dash" />

        {/* Bill info */}
        <div className="row"><span>Bill No:</span><span><b>{bill.billNo}</b></span></div>
        <div className="row"><span>Date:</span><span>{formatDate(bill.date)}</span></div>
        <div className="row"><span>Time:</span><span>{formatTime(bill.date)}</span></div>
        {(bill.customerName || bill.customerMobile) && (
          <>
            {bill.customerName && <div className="row"><span>Customer:</span><span>{bill.customerName}</span></div>}
            {bill.customerMobile && <div className="row"><span>Mobile:</span><span>{bill.customerMobile}</span></div>}
          </>
        )}
        <div className="dash" />

        {/* Items */}
        {orderWithOffers(bill.items ?? []).map((it) => isOfferItem(it) ? (
          <div key={it.id} style={{ marginBottom: 4, paddingLeft: 10 }}>
            <div className="item-name">→ {offerLabel(it)}: {it.description}{it.quantity > 1 ? ` x${it.quantity}` : ""}</div>
            <div className="row small"><span>{it.quantity} x {formatMoney(it.price)}</span><span>{it.total === 0 ? "Complimentary" : formatMoney(it.total)}</span></div>
          </div>
        ) : (
          <div key={it.id} style={{ marginBottom: 4 }}>
            <div className="item-name">{it.description || it.categoryName}</div>
            {pathUnderDescription(it) && <div className="small">{pathUnderDescription(it)}</div>}
            {(() => {
              const v = itemPriceView(it, formatMoney);
              return (
                <div className="row">
                  <span>{it.quantity}{v.rate ? <> x {v.struckRate ? <s>{v.rate}</s> : v.rate}</> : ""}</span>
                  <span>{v.amount}</span>
                </div>
              );
            })()}
            {it.itemDiscount > 0 && (
              <div className="row small">
                <span>Item discount</span>
                <span>-{formatMoney(it.itemDiscount)}</span>
              </div>
            )}
          </div>
        ))}
        <div className="dash" />

        {/* Totals */}
        {a.savings > 0 && <div className="row"><span>Subtotal</span><span>{formatMoney(a.gross)}</span></div>}
        {a.itemDiscounts > 0 && <div className="row"><span>Item discounts</span><span>-{formatMoney(a.itemDiscounts)}</span></div>}
        {a.billDiscount > 0 && <div className="row"><span>Bill discount ({bill.discountPercent}%)</span><span>-{formatMoney(a.billDiscount)}</span></div>}
        <div className="row total"><span>TOTAL</span><span>{formatMoney(bill.total)}</span></div>
        {billHasGst(bill.items) && gst.hasGst && (
          <>
            {gst.rows.map((g) => (
              <div key={g.rate} className="row small"><span>GST {g.rate}% on {formatMoney(g.taxable)}</span><span>{formatMoney(g.gst)}</span></div>
            ))}
            <div className="row small"><span>Total incl. GST of</span><span>{formatMoney(gst.totalGst)}</span></div>
          </>
        )}
        {a.savings > 0 && (
          <div className="row"><span><b>You saved</b></span><span><b>{formatMoney(a.savings)} ({a.savingsPercent}%)</b></span></div>
        )}
        <div className="row"><span>{paidLabel(bill.amountDue)}</span><span>{formatMoney(bill.amountPaid)}</span></div>
        {bill.amountDue > 0 && (
          <>
            <div className="row due"><span>BALANCE DUE</span><span>{formatMoney(bill.amountDue)}</span></div>
            {bill.dueDate && <div className="row small"><span>Due by</span><span>{formatDate(bill.dueDate)}</span></div>}
          </>
        )}
        <div className="row small"><span>Status</span><span><b>{PAYMENT_STATUS_LABELS[bill.paymentStatus as PaymentStatus] ?? bill.paymentStatus}</b></span></div>

        {/* Payment breakdown */}
        {payments.length > 0 && (
          <>
            <div className="dash" />
            <div className="small"><b>Payments</b></div>
            {payments.map((p, i) => (
              <div key={i}>
                <div className="row"><span>{p.mode}</span><span>{formatMoney(p.amount)}</span></div>
                {p.note && <div className="small" style={{ paddingLeft: 8 }}>{p.note}</div>}
              </div>
            ))}
          </>
        )}
        <div className="dash" />

        {/* Tracking link + footer */}
        <div className="center small">Track &amp; Download:</div>
        <div className="center small link">{link}</div>
        <div className="dash" />
        <div className="center" style={{ marginTop: 4 }}>Thank you for your visit!</div>
      </div>
    </div>
  );
}
