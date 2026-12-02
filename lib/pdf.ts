import type { Bill, BillItem, PrescriptionLite, ShopInfo } from "@/lib/types";
import { formatDate, formatMoney as money, formatTime } from "@/lib/format";
import { trackingUrl } from "@/lib/trackingUrl";
import { PAYMENT_STATUS_LABELS, paidLabel, type PaymentStatus } from "@/lib/payments";
import { billAmounts } from "@/lib/discount";
import { imageFormat, upiConfigured, upiLink, upiQrAmount, upiShown, upiSlots } from "@/lib/upi";
import { billHasGst, gstBreakdown } from "@/lib/gst";
import { quotationExpiry } from "@/lib/quotationDates";
import { isOfferItem, offerLabel, orderWithOffers } from "@/lib/offerItems";
import { pathUnderDescription } from "@/lib/categoryPath";

/** What the PDF needs from a bill (the public tracking page supplies exactly this, without private fields). */
export type PdfBill = Pick<
  Bill,
  | "billNo"
  | "date"
  | "customerName"
  | "customerMobile"
  | "trackingToken"
  | "total"
  | "discountAmount"
  | "discountPercent"
  | "amountPaid"
  | "amountDue"
  | "paymentStatus"
  | "dueDate"
  | "payments"
  | "type"
  | "quotationValidDays"
> & {
  isWalkin?: boolean; // "Walk-in / items ready now": a small "Walk-in" label is printed next to the bill number
  // Each line prints its description and, under it, its category path (only the levels that were chosen).
  items?: (Pick<BillItem, "description" | "quantity" | "price" | "total"> & Partial<Pick<BillItem, "id" | "parentItemId" | "categoryName" | "subCategoryName" | "variantName" | "itemDiscount" | "itemDiscountType" | "gstRate">>)[];
  prescriptions?: PrescriptionLite[];
};

function imageSize(src: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = reject;
    img.src = src;
  });
}

const GREEN: [number, number, number] = [21, 128, 61];
const RED: [number, number, number] = [185, 28, 28];
const GRAY: [number, number, number] = [100, 100, 100];
const dash = (v: string | null | undefined) => (v && v.trim() ? v : "—");

/**
 * One bill = one A4 page, always. The bill is drawn at the normal size first; when it does not fit, the next level
 * is tried: first the item rows get a smaller font (down to 8) and tighter padding, then the header / footer sections
 * (logo, shop name, spacing, QR, prescription) are squeezed a little, and only as a last resort (hundreds of lines)
 * does the row font go below 8 so that the bill still never spills onto a second page.
 */
type Level = { font: number; pad: number; hdr: number; flat?: boolean; cols?: 1 | 2 };
const LEVELS: Level[] = [
  { font: 8.5, pad: 2.2, hdr: 1 }, // normal
  { font: 8.5, pad: 1.5, hdr: 1 },
  { font: 8, pad: 1.0, hdr: 1, flat: true }, // minimum row font; every row one line
  { font: 8, pad: 0.6, hdr: 1, flat: true },
  { font: 8, pad: 0.5, hdr: 0.85, flat: true }, // header / footer sections get slightly shorter
  { font: 8, pad: 0.4, hdr: 0.7, flat: true },
  // Last resort, only for a bill with far more lines than a page can hold in one column: two columns of lines.
  { font: 8, pad: 0.4, hdr: 0.7, flat: true, cols: 2 },
  { font: 7, pad: 0.4, hdr: 0.7, flat: true, cols: 2 },
  { font: 6.5, pad: 0.3, hdr: 0.65, flat: true, cols: 2 },
  { font: 6, pad: 0.3, hdr: 0.6, flat: true, cols: 2 },
  { font: 5.5, pad: 0.25, hdr: 0.55, flat: true, cols: 2 },
  { font: 5, pad: 0.2, hdr: 0.55, flat: true, cols: 2 },
  { font: 4.5, pad: 0.15, hdr: 0.5, flat: true, cols: 2 },
  { font: 4, pad: 0.1, hdr: 0.5, flat: true, cols: 2 },
];

/** Build an A4 bill for a bill (client-side only). All amounts use the ₹ sign (an embedded font provides the glyph). */
export async function buildBillPdf(bill: PdfBill, mainShop: ShopInfo) {
  let last: Awaited<ReturnType<typeof drawBill>> | null = null;
  for (const level of LEVELS) {
    last = await drawBill(bill, mainShop, level);
    if (last.fits) break;
  }
  return last!.doc;
}

async function drawBill(bill: PdfBill, mainShop: ShopInfo, L: Level) {
  const H = L.hdr; // vertical-space factor for header / footer / gaps (1 = normal)
  let overflow = false; // something would have needed a second page
  const shop = mainShop;
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const font = await import("@/lib/pdfFont"); // loaded only when a PDF is made

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  // jsPDF's built-in fonts have no ₹, so a small DejaVu Sans subset is embedded (regular + bold).
  const F = font.PDF_FONT_NAME;
  doc.addFileToVFS("DejaVuSans.ttf", font.PDF_FONT_REGULAR_BASE64);
  doc.addFileToVFS("DejaVuSans-Bold.ttf", font.PDF_FONT_BOLD_BASE64);
  doc.addFont("DejaVuSans.ttf", F, "normal");
  doc.addFont("DejaVuSans-Bold.ttf", F, "bold");
  doc.setFont(F, "normal");

  const pageW = doc.internal.pageSize.getWidth();
  const margin = 15;
  const right = pageW - margin;
  let y = 15;
  const lastTableY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const BOTTOM = 266; // content must end above the footer line (270)
  // Never paginate: a block that would run into the footer just marks this layout as "too big" (a tighter one is tried).
  const ensureSpace = (h: number) => {
    if (y + h > BOTTOM) overflow = true;
  };

  // ---------- Header: large logo on the left, FULL shop name + tagline / address / phone / GST on the right
  let logoBottom = y;
  let logoW = 0;
  if (shop.logo) {
    try {
      const { w, h } = await imageSize(shop.logo);
      const scale = Math.min((55 * H) / w, (32 * H) / h);
      const fmt = shop.logo.startsWith("data:image/jpeg") ? "JPEG" : "PNG";
      doc.addImage(shop.logo, fmt, margin, y, w * scale, h * scale);
      logoBottom = y + h * scale;
      logoW = w * scale;
    } catch {
      /* unreadable logo: print the bill without it */
    }
  }
  const hasLogo = logoW > 0;
  const tx = hasLogo ? right : pageW / 2;
  const align = hasLogo ? "right" : "center";
  const textW = hasLogo ? pageW - 2 * margin - logoW - 8 : pageW - 2 * margin;
  let ty = y + 7 * H;
  doc.setFont(F, "bold");
  doc.setFontSize(20 * Math.max(H, 0.8));
  const nameLines: string[] = doc.splitTextToSize(shop.shopName, textW);
  doc.text(nameLines, tx, ty, { align });
  ty += nameLines.length * 8 * Math.max(H, 0.8) - 1;
  doc.setFont(F, "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...GRAY);
  const small = (text: string) => {
    const lines: string[] = doc.splitTextToSize(text, textW);
    doc.text(lines, tx, ty, { align });
    ty += lines.length * 4 * Math.max(H, 0.85);
  };
  if (shop.tagline) small(shop.tagline);
  if (shop.address) small(shop.address);
  if (shop.phone) small(`Phone: ${shop.phone}`);
  if (shop.email) small(shop.email);
  if (shop.gstNumber) small(`GSTIN: ${shop.gstNumber}`);
  doc.setTextColor(0);
  y = Math.max(logoBottom, ty) + 3 * H;
  doc.setDrawColor(180);
  doc.line(margin, y, right, y);

  // ---------- "TAX INVOICE" (GST on) or "INVOICE", centred between two lines
  // A quotation is an estimate: titled QUOTATION, no GST breakdown, no payment / QR / prescription / tracking parts
  const quotation = bill.type === "QUOTATION";
  const validTill = quotation ? quotationExpiry({ date: bill.date, quotationValidDays: bill.quotationValidDays }) : null;
  const items = orderWithOffers(bill.items ?? []); // each offer / free item sits right under its main line
  const taxed = !quotation && billHasGst(items);
  const gst = gstBreakdown(items.map((it) => ({ total: it.total, gstRate: it.gstRate })), bill.total);
  y += 7 * H;
  doc.setFont(F, "bold");
  doc.setFontSize(13);
  doc.setTextColor(30, 30, 30);
  doc.text(quotation ? "QUOTATION" : shop.gstEnabled || taxed ? "TAX INVOICE" : "INVOICE", pageW / 2, y, { align: "center" });
  y += 3.5 * H;
  doc.setDrawColor(180);
  doc.line(margin, y, right, y);
  y += 7 * H;
  doc.setFont(F, "normal");
  doc.setTextColor(0);

  // ---------- Bill info
  doc.setFontSize(10);
  doc.setFont(F, "bold");
  const billNoText = `Bill No: ${bill.billNo}`;
  doc.text(billNoText, margin, y);
  if (bill.isWalkin) {
    // small "Walk-in" tag next to the bill number
    const bx = margin + doc.getTextWidth(billNoText) + 3;
    doc.setFontSize(7.5);
    const tw = doc.getTextWidth("Walk-in");
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(217, 119, 6);
    doc.setLineWidth(0.2);
    doc.roundedRect(bx, y - 3.4, tw + 4, 4.6, 1.2, 1.2, "FD");
    doc.setTextColor(146, 64, 14);
    doc.text("Walk-in", bx + 2, y);
    doc.setTextColor(0);
    doc.setFontSize(10);
  }
  doc.setFont(F, "normal");
  doc.text(`Date: ${formatDate(bill.date)}  ${formatTime(bill.date)}`, right, y, { align: "right" });
  y += 6 * Math.max(H, 0.8);
  if (bill.customerName || bill.customerMobile) {
    doc.text(`Customer: ${bill.customerName || "—"}`, margin, y);
    if (bill.customerMobile) doc.text(`Mobile: ${bill.customerMobile}`, right, y, { align: "right" });
    y += 6 * Math.max(H, 0.8);
  }

  // ---------- Items table: bold headers, zebra rows, Disc column, struck-through original for discounted lines
  const grossOf = (it: (typeof items)[number]) => Math.round(it.price * it.quantity * 100) / 100;
  // Customer-facing: Description | Qty | Price | Total, with the category path (Category › Sub › Variant) in small grey text under the description.
  // A Disc column appears only when at least one line has a discount (not in the two-column last resort).
  const twoCols = L.cols === 2;
  const showDisc = !twoCols && items.some((it) => (it.itemDiscount ?? 0) > 0);
  // Normal size: a discounted line is two lines tall (discount + % on two lines, the original amount struck through above the total).
  // Tighter layouts keep every row on one line (discount and % side by side, no struck-through amount).
  const discH = L.flat ? 0 : L.pad * 2 + L.font * 0.4057 * 2;
  const COL = showDisc ? { qty: 1, price: 2, disc: 3, total: 4 } : { qty: 1, price: 2, disc: -1, total: 3 };
  const W = twoCols ? { qty: 7, price: 15, total: 17, disc: 0 } : { qty: 14, price: 30, total: 32, disc: L.flat ? 34 : 28 };
  const COLS_N = showDisc ? 5 : 4;
  const itemsTable = (list: typeof items, left: number, rightMargin: number, startY: number) => {
    // Rows: each main line, then (when it has a category) a small grey "Category › Sub › Variant" row right under its description,
    // then its offer / free items. A main line and everything under it share one stripe colour.
    type Row = { it: (typeof items)[number]; kind: "item" | "path" | "offer" };
    const meta: Row[] = [];
    const body: object[][] = [];
    let group = -1;
    for (const it of list) {
      const offer = isOfferItem(it);
      if (!offer) group++;
      const fillColor: [number, number, number] = group % 2 ? [243, 244, 246] : [255, 255, 255];
      const cell = (content: string, styles: Record<string, unknown> = {}) => ({ content, styles: { fillColor, ...styles } });
      // An offer / free item: indented under its main line, "→ Free: Lens Cleaner 30 ML", price ₹0.00, total "Complimentary"
      if (offer) {
        const OFFER = { textColor: [107, 70, 10] as [number, number, number] };
        body.push([
          cell(`    → ${offerLabel(it)}: ${it.description || "—"}`, OFFER),
          cell(String(it.quantity), OFFER),
          cell(money(it.price), OFFER),
          ...(showDisc ? [cell("—", OFFER)] : []),
          cell(it.total === 0 ? "Complimentary" : money(it.total), OFFER),
        ]);
        meta.push({ it, kind: "offer" });
        continue;
      }
      const d = it.itemDiscount ?? 0;
      const pct = grossOf(it) > 0 ? Math.round((d / grossOf(it)) * 1000) / 10 : 0;
      const path = pathUnderDescription(it); // "" when there is no category, or the description already is the path
      const tight = path ? { cellPadding: { top: L.pad, bottom: 0.4, left: L.pad, right: L.pad } } : {}; // the path row hugs the description
      body.push([
        cell(it.description || it.categoryName || "—", tight),
        cell(String(it.quantity), tight),
        cell(money(it.price), tight),
        ...(showDisc ? [cell(d > 0 ? (L.flat ? `- ${money(d)} (${pct}%)` : `- ${money(d)}\n(${pct}%)`) : "—", tight)] : []),
        cell(money(it.total), { ...tight, ...(d > 0 && !L.flat ? { valign: "bottom", minCellHeight: discH } : {}) }),
      ]);
      meta.push({ it, kind: "item" });
      if (path) {
        body.push([
          {
            content: path,
            colSpan: COLS_N,
            styles: { fillColor, textColor: GRAY, fontStyle: "normal", halign: "left", fontSize: Math.max(6.5, L.font - 1.8), cellPadding: { top: 0, bottom: L.pad, left: L.pad, right: L.pad } },
          },
        ]);
        meta.push({ it, kind: "path" });
      }
    }
    return autoTable(doc, {
      startY,
      head: [["Description", "Qty", "Price", ...(showDisc ? ["Disc"] : []), "Total"]],
      body,
      theme: "striped",
      headStyles: { fillColor: [79, 70, 229], textColor: 255, fontStyle: "bold", font: F },
      bodyStyles: { fillColor: [255, 255, 255], textColor: 30 },
      alternateRowStyles: {},
      styles: { font: F, fontSize: L.font, cellPadding: L.pad, valign: "middle" },
      margin: { left, right: rightMargin, bottom: 297 - BOTTOM }, // a table that would pass the footer marks this layout as too big
      columnStyles: {
        [COL.qty]: { halign: "center", cellWidth: W.qty },
        [COL.price]: { halign: "right", cellWidth: W.price },
        ...(showDisc ? { [COL.disc]: { halign: "right", cellWidth: W.disc } } : {}),
        [COL.total]: { halign: "right", cellWidth: W.total, fontStyle: "bold" },
      },
      didParseCell: (d) => {
        if (d.section === "head" && d.column.index >= COL.qty) d.cell.styles.halign = d.column.index === COL.qty ? "center" : "right";
      },
      didDrawCell: (d) => {
        if (L.flat || d.section !== "body" || d.column.index !== COL.total) return;
        const m = meta[d.row.index];
        const it = m?.kind === "item" ? m.it : undefined;
        if (!it || !((it.itemDiscount ?? 0) > 0)) return;
        const text = money(grossOf(it));
        const x = d.cell.x + d.cell.width - d.cell.padding("right");
        const yy = d.cell.y + L.pad + 1.6 * (L.font / 8.5);
        doc.setFont(F, "normal");
        doc.setFontSize(Math.min(7, L.font - 1));
        doc.setTextColor(...GRAY);
        doc.text(text, x, yy, { align: "right" });
        const w = doc.getTextWidth(text);
        doc.setDrawColor(...GRAY);
        doc.setLineWidth(0.2);
        doc.line(x - w, yy - 0.9, x, yy - 0.9); // strike-through
        doc.setTextColor(0);
      },
    });
  };
  if (twoCols) {
    // Last resort for a huge bill: the lines run down two side-by-side columns, so everything still fits on one page.
    const mid = Math.ceil(items.length / 2);
    const colGap = 6;
    const half = (right - margin - colGap) / 2;
    itemsTable(items.slice(0, mid), margin, pageW - (margin + half), y + 1);
    const leftEnd = lastTableY();
    itemsTable(items.slice(mid), margin + half + colGap, margin, y + 1);
    y = Math.max(leftEnd, lastTableY()) + 6 * H;
  } else {
    itemsTable(items, margin, margin, y + 1);
    y = lastTableY() + 6 * H;
  }

  // ---------- Tax Breakdown (GST is inclusive: already inside the prices above)
  if (taxed && gst.hasGst) {
    ensureSpace(20 + gst.rows.length * 7);
    doc.setFont(F, "bold");
    doc.setFontSize(10);
    doc.setTextColor(30, 30, 30);
    doc.text("Tax Breakdown", margin, y);
    autoTable(doc, {
      startY: y + 2,
      margin: { left: margin, right: margin, bottom: 297 - BOTTOM },
      head: [["GST Rate", "Taxable Value", "CGST", "SGST", "Total GST"]],
      body: gst.rows.map((g) => [`${g.rate}%`, money(g.taxable), money(g.cgst), money(g.sgst), money(g.gst)]),
      foot: [["Total", money(gst.taxable), money(gst.cgst), money(gst.sgst), money(gst.totalGst)]],
      showFoot: "lastPage",
      theme: "grid",
      headStyles: { fillColor: [107, 114, 128], textColor: 255, fontStyle: "bold", font: F, halign: "right" },
      footStyles: { fillColor: [243, 244, 246], textColor: 30, fontStyle: "bold", font: F, halign: "right" },
      bodyStyles: { textColor: 30, halign: "right" },
      styles: { font: F, fontSize: 8.5, cellPadding: 2, lineColor: [209, 213, 219], lineWidth: 0.2 },
      columnStyles: { 0: { halign: "left", cellWidth: 26 } },
      didParseCell: (d) => {
        if (d.column.index === 0) d.cell.styles.halign = "left";
      },
    });
    y = lastTableY() + 5 * H;
    if (shop.gstNumber) {
      doc.setFont(F, "bold");
      doc.setFontSize(9);
      doc.setTextColor(30, 30, 30);
      doc.text(`GSTIN: ${shop.gstNumber}`, margin, y);
      y += 5 * H;
    }
    doc.setFont(F, "normal");
    doc.setFontSize(8);
    doc.setTextColor(...GRAY);
    doc.text(`Amount includes GST of ${money(gst.totalGst)}${gst.nonGst > 0 ? `  ·  ${money(gst.nonGst)} is for items without GST` : ""}`, margin, y);
    doc.setTextColor(0);
    y += 7 * H;
  }

  // ---------- Totals (right-aligned label + amount columns)
  const a = billAmounts({ total: bill.total, discountAmount: bill.discountAmount, items });
  const labelX = right - 46; // label column right edge; amounts end at `right`
  const row = (label: string, value: string, o: { bold?: boolean; size?: number; color?: [number, number, number]; gap?: number } = {}) => {
    doc.setFont(F, o.bold ? "bold" : "normal");
    doc.setFontSize(o.size ?? 9.5);
    doc.setTextColor(...(o.color ?? [30, 30, 30]));
    doc.text(label, labelX, y, { align: "right" });
    doc.text(value, right, y, { align: "right" });
    y += (o.gap ?? 5.6) * Math.max(H, 0.8);
  };
  const rule = () => {
    doc.setDrawColor(150);
    doc.setLineWidth(0.3);
    doc.line(labelX - 38, y - 3.6, right, y - 3.6);
    y += 1.4 * H;
  };

  const hasDiscount = a.savings > 0;
  if (hasDiscount) row("Subtotal:", money(a.gross));
  if (a.itemDiscounts > 0) row("Item Discounts:", `- ${money(a.itemDiscounts)}`);
  if (a.billDiscount > 0) row(`Bill Discount (${bill.discountPercent}%):`, `- ${money(a.billDiscount)}`);
  if (hasDiscount) rule();
  y += 1;
  row(taxed ? "Total (incl. GST):" : "Grand Total:", money(a.grandTotal), { bold: true, size: 13, gap: 7 });
  if (hasDiscount) {
    row("You saved:", `${money(a.savings)} (${a.savingsPercent}%)`, { color: GREEN, gap: 6 });
    rule();
    y += 1;
  }
  if (quotation) {
    if (validTill) row("Valid till:", formatDate(validTill), { bold: true });
  } else {
    row(`${paidLabel(bill.amountDue)}:`, money(bill.amountPaid), { color: GREEN });
    row("Balance Due:", money(bill.amountDue), { bold: bill.amountDue > 0, color: bill.amountDue > 0 ? RED : [30, 30, 30] });
    if (bill.amountDue > 0 && bill.dueDate) row("Due by:", formatDate(bill.dueDate), { size: 8.5, color: GRAY });
    row("Payment Status:", (PAYMENT_STATUS_LABELS[bill.paymentStatus as PaymentStatus] ?? bill.paymentStatus).toUpperCase(), { bold: true });
  }
  doc.setTextColor(0);

  // ---------- Payment summary: money received per mode, total paid, balance due
  if (!quotation) {
    const byMode = (m: string) => bill.payments.filter((p) => p.mode === m).reduce((t, p) => t + p.amount, 0);
    const other = bill.payments.filter((p) => p.mode !== "Cash" && p.mode !== "UPI" && p.mode !== "Card").reduce((t, p) => t + p.amount, 0);
    const body: string[][] = [["Cash", money(byMode("Cash"))], ["UPI", money(byMode("UPI"))], ["Card", money(byMode("Card"))]];
    if (other > 0) body.push(["Other", money(other)]);
    body.push(["Total Paid", money(bill.amountPaid)], ["Balance Due", money(bill.amountDue)]);
    y += 3 * H;
    if (H <= 0.7) {
      // Squeezed layout: the same payment summary as one line instead of a table
      const parts = body.map(([k, v]) => `${k}: ${v}`);
      doc.setFont(F, "bold");
      doc.setFontSize(8);
      doc.setTextColor(30, 30, 30);
      doc.text("Payments", margin, y);
      doc.setFont(F, "normal");
      const lines: string[] = doc.splitTextToSize(parts.join("   ·   "), right - margin - 17);
      doc.text(lines, margin + 17, y);
      doc.setTextColor(0);
      y += lines.length * 3.8 - 2;
    } else {
      autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin, bottom: 297 - BOTTOM },
        tableWidth: 90,
        head: [["PAYMENT MODE", "AMOUNT"]],
        body,
        headStyles: { fillColor: [107, 114, 128], textColor: 255, fontStyle: "bold", font: F },
        styles: { font: F, fontSize: 8.5, cellPadding: 1.8 * Math.max(H, 0.6) },
        columnStyles: { 1: { halign: "right", cellWidth: 36 } },
        didParseCell: (d) => {
          if (d.section === "head" && d.column.index === 1) d.cell.styles.halign = "right";
          if (d.section !== "body") return;
          const last = body.length - 1;
          if (d.row.index === last - 1) d.cell.styles.fontStyle = "bold"; // Total Paid
          if (d.row.index === last) {
            d.cell.styles.fontStyle = bill.amountDue > 0 ? "bold" : "normal"; // Balance Due: bold red while something is owed
            if (bill.amountDue > 0) d.cell.styles.textColor = RED;
          }
        },
      });
      y = lastTableY();
    }
  }

  // ---------- UPI: the shop's own QR image(s) — "Scan to Pay", 35 × 35 mm each, side by side
  const uploaded = !quotation && upiShown(shop) ? upiSlots(shop).filter((s) => s.qr) : [];
  if (uploaded.length > 0) {
    try {
      const SIZE = 35 * H;
      const GAP = 24;
      const pageW = doc.internal.pageSize.getWidth();
      const rowW = uploaded.length * SIZE + (uploaded.length - 1) * GAP;
      y += 8 * H;
      ensureSpace(SIZE + 26 * H);
      const headingY = y;
      y += 3;
      let drawn = 0;
      for (const [i, s] of uploaded.entries()) {
        const x = (pageW - rowW) / 2 + i * (SIZE + GAP);
        try {
          doc.addImage(s.qr!, imageFormat(s.qr!), x, y, SIZE, SIZE);
        } catch {
          continue; // this image can't be embedded: skip it, the bill still prints
        }
        drawn++;
        doc.setFont(F, "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(30, 30, 30);
        if (s.name) doc.text(s.name, x + SIZE / 2, y + SIZE + 5, { align: "center", maxWidth: SIZE + GAP - 2 });
        doc.setFont(F, "normal");
        doc.setFontSize(8);
        doc.setTextColor(...GRAY);
        if (s.id) doc.text(s.id, x + SIZE / 2, y + SIZE + (s.name ? 9.5 : 5), { align: "center", maxWidth: SIZE + GAP - 2 });
      }
      if (drawn > 0) {
        doc.setFont(F, "bold");
        doc.setFontSize(11);
        doc.setTextColor(30, 30, 30);
        doc.text("Scan to Pay", pageW / 2, headingY, { align: "center" }); // only when at least one image made it in
        y += SIZE + 11 * H;
      }
    } catch {
      /* the bill still prints without the QR */
    }
  }

  // ---------- UPI QR generated for the amount: scan to pay the balance (or the UPI amount) — only when no QR image was uploaded
  const qrAmount = upiQrAmount({ amountDue: bill.amountDue, payments: bill.payments });
  if (!quotation && uploaded.length === 0 && upiConfigured(shop) && shop.upiId && qrAmount > 0) {
    try {
      const QR = await import("qrcode");
      const dataUrl = await (QR.default ?? QR).toDataURL(upiLink({ upiId: shop.upiId, upiName: shop.upiName, amount: qrAmount, billNo: bill.billNo }), {
        margin: 1,
        width: 320,
      });
      y += 8 * H;
      ensureSpace(42 * H);
      doc.addImage(dataUrl, "PNG", margin, y, 34 * H, 34 * H);
      doc.setFont(F, "bold");
      doc.setFontSize(11);
      doc.setTextColor(30, 30, 30);
      doc.text("Scan QR to pay", margin + 40 * H, y + 10 * H);
      doc.setFontSize(14);
      doc.text(money(qrAmount), margin + 40 * H, y + 18 * H);
      doc.setFont(F, "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(...GRAY);
      doc.text(`UPI: ${shop.upiId}`, margin + 40 * H, y + 24 * H);
      y += 34 * H;
    } catch {
      /* the bill still prints without the QR */
    }
  }

  // ---------- Prescription (when the bill has one)
  const rx = quotation ? undefined : bill.prescriptions?.[0];
  if (rx) {
    y += 8 * H;
    ensureSpace(36 * H);
    doc.setFont(F, "bold");
    doc.setFontSize(10);
    doc.setTextColor(30, 30, 30);
    doc.text("Prescription", margin, y);
    y += 2;
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin, bottom: 297 - BOTTOM },
      tableWidth: 110,
      head: [["", "SPH", "CYL", "AXIS"]],
      body: [
        ["Right Eye (OD)", dash(rx.odSph), dash(rx.odCyl), dash(rx.odAxis)],
        ["Left Eye (OS)", dash(rx.osSph), dash(rx.osCyl), dash(rx.osAxis)],
      ],
      headStyles: { fillColor: [107, 114, 128], textColor: 255, fontStyle: "bold", font: F, halign: "center" },
      styles: { font: F, fontSize: 8.5, cellPadding: 1.8, halign: "center" },
      columnStyles: { 0: { halign: "left", fontStyle: "bold", cellWidth: 38 } },
    });
    y = lastTableY() + 5 * H;
    doc.setFont(F, "normal");
    doc.setFontSize(9);
    doc.setTextColor(30, 30, 30);
    // ADD of each eye: "ADD R: +1.50  L: +1.75" (an older prescription with one ADD shows it for both eyes)
    const addR = rx.odAdd ?? rx.add, addL = rx.osAdd ?? rx.add;
    const addText = addR || addL ? `ADD R: ${dash(addR)}  L: ${dash(addL)}` : "ADD: —";
    doc.text(`${addText}      PD: ${dash(rx.pd)}`, margin, y);
    if (rx.remarks) {
      y += 5;
      const lines: string[] = doc.splitTextToSize(`Remarks: ${rx.remarks}`, 120);
      doc.text(lines, margin, y);
      y += (lines.length - 1) * 4.2;
    }
  }

  // ---------- One link: track the order and download the bill
  if (!quotation) {
    const link = trackingUrl(bill.trackingToken);
    y += 9 * H;
    ensureSpace(4);
    doc.setFont(F, "normal");
    doc.setFontSize(9);
    doc.setTextColor(...GRAY);
    doc.text("Track & Download:", margin, y);
    doc.setTextColor(37, 99, 235);
    doc.textWithLink(link, margin + doc.getTextWidth("Track & Download: ") + 0.5, y, { url: link });
    doc.setTextColor(0);
  }

  if (y > BOTTOM) overflow = true; // the last line of content ended below the footer line

  // ---------- Footer (the single page)
  for (let i = 1; i <= doc.getNumberOfPages(); i++) {
    doc.setPage(i);
    doc.setDrawColor(180);
    doc.setLineWidth(0.2);
    doc.line(margin, 270, right, 270);
    doc.setFont(F, "normal");
    doc.setFontSize(10);
    doc.setTextColor(...GRAY);
    if (quotation) {
      doc.setFontSize(9);
      const note = `This is a quotation, not a final invoice.${validTill ? ` Valid till ${formatDate(validTill)}.` : ""}`;
      doc.text(note, pageW / 2, 277, { align: "center", maxWidth: right - margin });
    } else {
      doc.text("Thank you for your visit", pageW / 2, 277, { align: "center" });
    }
  }

  return { doc, fits: !overflow && doc.getNumberOfPages() === 1 };
}

/**
 * Open the bill PDF in a new tab. Pass a window opened synchronously in the click handler
 * (before any await) so browsers don't treat it as a blocked popup. Falls back to a download.
 */
export async function openBillPdf(bill: PdfBill, shop: ShopInfo, target?: Window | null) {
  const doc = await buildBillPdf(bill, shop);
  const url = URL.createObjectURL(doc.output("blob"));
  if (target && !target.closed) {
    target.location.href = url;
  } else if (!window.open(url, "_blank")) {
    doc.save(`bill-${bill.billNo}.pdf`);
  }
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
}
