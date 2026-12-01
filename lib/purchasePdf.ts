import type { ShopInfo } from "@/lib/types";
import { formatDate, formatMoney as money } from "@/lib/format";
import { PURCHASE_STATUS_LABELS, isPurchaseStatus, type PurchaseRow } from "@/lib/purchaseTypes";

const GRAY: [number, number, number] = [100, 100, 100];
const num = (n: number) => String(Math.round(n * 1000) / 1000);

/** A4 purchase receipt "for your records" (client-side only). Amounts use ₹ via the embedded font. */
export async function buildPurchasePdf(p: PurchaseRow, shop: ShopInfo) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const font = await import("@/lib/pdfFont");

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const F = font.PDF_FONT_NAME;
  doc.addFileToVFS("DejaVuSans.ttf", font.PDF_FONT_REGULAR_BASE64);
  doc.addFileToVFS("DejaVuSans-Bold.ttf", font.PDF_FONT_BOLD_BASE64);
  doc.addFont("DejaVuSans.ttf", F, "normal");
  doc.addFont("DejaVuSans-Bold.ttf", F, "bold");
  doc.setFont(F, "normal");

  const pageW = doc.internal.pageSize.getWidth();
  const margin = 15;
  const right = pageW - margin;
  let y = 16;
  const lastY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const ensure = (h: number) => {
    if (y + h > 270) {
      doc.addPage();
      y = 20;
    }
  };

  // ---- shop (the buyer)
  doc.setFont(F, "bold");
  doc.setFontSize(17);
  doc.text(shop.shopName, pageW / 2, y, { align: "center" });
  y += 5;
  doc.setFont(F, "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...GRAY);
  for (const t of [shop.address, shop.phone ? `Phone: ${shop.phone}` : null, shop.gstNumber ? `GSTIN: ${shop.gstNumber}` : null]) {
    if (!t) continue;
    for (const line of doc.splitTextToSize(t, pageW - 2 * margin) as string[]) {
      doc.text(line, pageW / 2, y, { align: "center" });
      y += 4;
    }
  }
  y += 2;
  doc.setDrawColor(190);
  doc.line(margin, y, right, y);
  y += 7;
  doc.setTextColor(30, 30, 30);
  doc.setFont(F, "bold");
  doc.setFontSize(13);
  doc.text("PURCHASE RECEIPT", pageW / 2, y, { align: "center" });
  y += 8;

  // ---- supplier + invoice
  doc.setFontSize(9);
  doc.setFont(F, "bold");
  doc.text("Supplier", margin, y);
  doc.text("Invoice", right, y, { align: "right" });
  y += 5;
  doc.setFont(F, "normal");
  const left: string[] = [p.supplier.name];
  if (p.supplier.gstin) left.push(`GSTIN: ${p.supplier.gstin}`);
  const addr = [p.supplier.address, p.supplier.city, p.supplier.state].filter(Boolean).join(", ");
  if (addr) left.push(...(doc.splitTextToSize(addr, 95) as string[]));
  if (p.supplier.phone) left.push(`Phone: ${p.supplier.phone}`);
  const status = isPurchaseStatus(p.status) ? PURCHASE_STATUS_LABELS[p.status] : p.status;
  const rightLines = [`Invoice No: ${p.invoiceNo || "—"}`, `Date: ${formatDate(p.invoiceDate)}`, `Status: ${status}`];
  const rows = Math.max(left.length, rightLines.length);
  for (let i = 0; i < rows; i++) {
    if (left[i]) doc.text(left[i], margin, y);
    if (rightLines[i]) doc.text(rightLines[i], right, y, { align: "right" });
    y += 4.6;
  }
  y += 3;

  // ---- items
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [["#", "Product", "Qty", "Rate", "GST %", "GST", "Total"]],
    body: p.items.map((it, i) => [
      String(i + 1),
      it.productName + (it.categoryName ? `\n${it.categoryName}` : ""),
      `${num(it.qty)} ${it.unit ?? ""}`.trim(),
      money(it.costPrice),
      `${num(it.gstRate)}%`,
      money(it.gstAmount),
      money(it.totalAmount),
    ]),
    headStyles: { fillColor: [79, 70, 229], textColor: 255, fontStyle: "bold", font: F },
    styles: { font: F, fontSize: 8.5, cellPadding: 1.8 },
    columnStyles: { 0: { cellWidth: 8 }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right", fontStyle: "bold" } },
    didParseCell: (d) => {
      if (d.section === "head" && d.column.index >= 2) d.cell.styles.halign = "right";
    },
  });
  y = lastY() + 6;

  // ---- GST by rate + totals
  const byRate = new Map<number, { taxable: number; gst: number }>();
  for (const it of p.items) {
    if (it.gstRate <= 0) continue;
    const r = byRate.get(it.gstRate) ?? { taxable: 0, gst: 0 };
    r.taxable += it.costPrice * it.qty;
    r.gst += it.gstAmount;
    byRate.set(it.gstRate, r);
  }
  ensure(30 + byRate.size * 5);
  const line = (label: string, value: string, bold = false, size = 9) => {
    doc.setFont(F, bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(30, 30, 30);
    doc.text(label, right - 60, y);
    doc.text(value, right, y, { align: "right" });
    y += size > 10 ? 7 : 5;
  };
  line("Subtotal (before GST)", money(p.subtotal));
  for (const [rate, v] of [...byRate].sort((a, b) => a[0] - b[0])) {
    doc.setFont(F, "normal");
    doc.setFontSize(8);
    doc.setTextColor(...GRAY);
    doc.text(`GST ${num(rate)}% on ${money(v.taxable)}`, right - 60, y);
    doc.text(money(v.gst), right, y, { align: "right" });
    y += 4.5;
  }
  line("Total GST (input credit)", money(p.totalGst));
  doc.setDrawColor(150);
  doc.line(right - 60, y - 1.5, right, y - 1.5);
  y += 4;
  line("Grand Total", money(p.totalAmount), true, 12);

  if (p.notes) {
    y += 3;
    ensure(16);
    doc.setFont(F, "bold");
    doc.setFontSize(9);
    doc.setTextColor(30, 30, 30);
    doc.text("Notes", margin, y);
    y += 4.5;
    doc.setFont(F, "normal");
    doc.setTextColor(...GRAY);
    for (const l of doc.splitTextToSize(p.notes, pageW - 2 * margin) as string[]) {
      ensure(5);
      doc.text(l, margin, y);
      y += 4.2;
    }
  }
  return doc;
}

/** Open in a new tab (pass a window opened in the click handler), or download when popups are blocked. */
export async function openPurchasePdf(p: PurchaseRow, shop: ShopInfo, target?: Window | null) {
  const doc = await buildPurchasePdf(p, shop);
  const url = URL.createObjectURL(doc.output("blob"));
  if (target && !target.closed) target.location.href = url;
  else if (!window.open(url, "_blank")) doc.save(`purchase-${p.invoiceNo || p.id}.pdf`);
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
}
