"use client";

import { useEffect, useRef } from "react";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import { trackingUrl } from "@/lib/trackingUrl";
import { readPayments } from "@/lib/payments";
import { billAmounts } from "@/lib/discount";
import { isOfferItem, orderWithOffers } from "@/lib/offerItems";
import type { Bill } from "@/lib/types";

interface RxView {
  odSph: string | null;
  odCyl: string | null;
  odAxis: string | null;
  osSph: string | null;
  osCyl: string | null;
  osAxis: string | null;
}

// 80mm paper = 302px at 96 DPI (58mm = 219px). No logo (too wide for the roll), monospace, no page margins.
const css = (px: number, mm: number) => `
@page { size: ${mm}mm auto; margin: 0; }
html, body { margin: 0; padding: 0; background: #e5e7eb; }
.th { width: ${px}px; max-width: 100%; margin: 0 auto; padding: 6px 4px; box-sizing: border-box; background: #fff; color: #000; font-family: "Courier New", ui-monospace, Menlo, monospace; font-size: 12px; line-height: 1.3; }
.th .c { text-align: center; }
.th .shop { font-size: 16px; font-weight: 700; }
.th .sm { font-size: 10px; }
.th .dash { border-top: 1px dashed #000; margin: 5px 0; }
.th .row { display: flex; justify-content: space-between; gap: 6px; }
.th .row > span:last-child { text-align: right; white-space: nowrap; }
.th .item { display: grid; grid-template-columns: 22px 1fr auto; gap: 4px; margin-bottom: 2px; }
.th .item .q { text-align: right; }
.th .item .n { word-break: break-word; }
.th .item .p { text-align: right; white-space: nowrap; }
.th .total { font-size: 14px; font-weight: 700; }
.th .link { word-break: break-all; }
.bar { display: flex; gap: 8px; justify-content: center; padding: 10px; font-family: system-ui, sans-serif; }
.bar button { min-height: 44px; padding: 0 18px; border-radius: 8px; border: 1px solid #9ca3af; background: #fff; font-size: 15px; }
.bar button.p { background: #4f46e5; color: #fff; border-color: #4f46e5; }
@media print {
  @page { size: ${mm}mm auto; margin: 0; }
  html, body { background: #fff !important; width: ${mm}mm; }
  .bar { display: none !important; }
  .th { width: ${mm}mm; max-width: none; padding: 2mm; }
}
`;

/** Chrome / Edge ignore "size: 80mm auto": give the page the receipt's exact length when printing. */
function fitPaper(el: HTMLElement | null, mm: number) {
  if (!el) return;
  const h = Math.ceil((el.getBoundingClientRect().height * 25.4) / 96 + 4);
  let tag = document.getElementById("thermal-paper") as HTMLStyleElement | null;
  if (!tag) {
    tag = document.createElement("style");
    tag.id = "thermal-paper";
    document.head.appendChild(tag);
  }
  tag.textContent = `@page { size: ${mm}mm ${h}mm; margin: 0; }`;
}

const dash = (v: string | null | undefined) => (v && v.trim() ? v.trim() : "-");

export default function ThermalView({ bill, shop, rx, paper }: { bill: Bill; shop: { shopName: string; address: string | null; phone: string | null; gstNumber: string | null }; rx: RxView | null; paper: 58 | 80 }) {
  const ref = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const px = paper === 58 ? 219 : 302;
  const printNow = () => {
    fitPaper(ref.current, paper);
    window.print();
  };
  // the print dialog opens by itself, 300ms after the page appears
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const t = setTimeout(printNow, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const a = billAmounts(bill);
  const payments = readPayments(bill.payments);
  const modes = Array.from(new Set(payments.map((p) => p.mode)));
  const items = orderWithOffers(bill.items ?? []);

  return (
    <div>
      <style>{css(px, paper)}</style>
      <div className="bar">
        <button className="p" onClick={printNow}>🖨 Print</button>
        <button onClick={() => window.close()}>Close</button>
      </div>
      <div className="th" ref={ref}>
        <div className="c">
          <div className="shop">{shop.shopName}</div>
          {shop.address && <div className="sm" style={{ whiteSpace: "pre-line" }}>{shop.address}</div>}
          {shop.phone && <div className="sm">Ph: {shop.phone}</div>}
          {shop.gstNumber && <div className="sm">GSTIN: {shop.gstNumber}</div>}
        </div>
        <div className="dash" />
        <div className="row"><span>Bill No:</span><span><b>{bill.billNo}</b></span></div>
        <div className="row"><span>Date:</span><span>{formatDate(bill.date)} {formatTime(bill.date)}</span></div>
        {bill.customerName && <div className="row"><span>Customer:</span><span>{bill.customerName}</span></div>}
        {bill.customerMobile && <div className="row"><span>Mobile:</span><span>{bill.customerMobile}</span></div>}
        <div className="dash" />
        {items.map((it) => (
          <div className="item" key={it.id}>
            <span className="q">{it.quantity}</span>
            <span className="n">{isOfferItem(it) ? "→ " : ""}{it.description || it.categoryName}</span>
            <span className="p">{isOfferItem(it) && it.total === 0 ? "Free" : formatMoney(it.total)}</span>
          </div>
        ))}
        <div className="dash" />
        {a.savings > 0 && <div className="row"><span>Subtotal</span><span>{formatMoney(a.gross)}</span></div>}
        {a.savings > 0 && <div className="row"><span>Discount</span><span>-{formatMoney(a.savings)}</span></div>}
        <div className="row total"><span>Grand Total</span><span>{formatMoney(bill.total)}</span></div>
        <div className="row"><span>Amount Paid</span><span>{formatMoney(bill.amountPaid)}</span></div>
        <div className="row"><span>Balance Due</span><span><b>{formatMoney(bill.amountDue)}</b></span></div>
        <div className="dash" />
        <div className="row"><span>Payment:</span><span>{modes.length ? modes.join(", ") : "-"}</span></div>
        {rx && (
          <>
            <div className="dash" />
            <div className="sm"><b>Prescription</b></div>
            <div className="sm">R: {dash(rx.odSph)} {dash(rx.odCyl)} {dash(rx.odAxis)}</div>
            <div className="sm">L: {dash(rx.osSph)} {dash(rx.osCyl)} {dash(rx.osAxis)}</div>
            <div className="sm">(SPH CYL AXS)</div>
          </>
        )}
        <div className="dash" />
        <div className="c sm link">{trackingUrl(bill.trackingToken)}</div>
        <div className="c" style={{ marginTop: 4 }}>Thank you!</div>
      </div>
    </div>
  );
}
