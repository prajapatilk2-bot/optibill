import type { Bill, BillItem, ShopInfo } from "@/lib/types";
import { formatDate, formatTime } from "@/lib/format";
import { trackingUrl } from "@/lib/trackingUrl";
import { PAYMENT_STATUS_LABELS, paidLabel, subtotalOf, type PaymentStatus } from "@/lib/payments";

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
> & { items?: Pick<BillItem, "categoryName" | "description" | "quantity" | "price" | "total">[] };

function imageSize(src: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = reject;
    img.src = src;
  });
}

// jsPDF's built-in fonts have no ₹ glyph, so the PDF uses "Rs.".
const money = (n: number) =>
  `Rs. ${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Build an A4 receipt for a bill (client-side only). */
export async function buildBillPdf(bill: PdfBill, shop: ShopInfo) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 15;
  let y = 15;

  // Header: logo on the left, shop name / tagline / address / phone on the right
  let logoBottom = y;
  let hasLogo = false;
  if (shop.logo) {
    try {
      const { w, h } = await imageSize(shop.logo);
      const scale = Math.min(40 / w, 25 / h);
      const fmt = shop.logo.startsWith("data:image/jpeg") ? "JPEG" : "PNG";
      doc.addImage(shop.logo, fmt, margin, y, w * scale, h * scale);
      logoBottom = y + h * scale;
      hasLogo = true;
    } catch {
      /* unreadable logo: print the receipt without it */
    }
  }
  const tx = hasLogo ? pageW - margin : pageW / 2;
  const align = hasLogo ? "right" : "center";
  let ty = y + 6;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.text(shop.shopName, tx, ty, { align, maxWidth: hasLogo ? 120 : pageW - 2 * margin });
  ty += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(90);
  if (shop.tagline) {
    doc.text(shop.tagline, tx, ty, { align, maxWidth: 120 });
    ty += 4.5;
  }
  if (shop.address) {
    const lines: string[] = doc.splitTextToSize(shop.address, 90);
    doc.text(lines, tx, ty, { align });
    ty += lines.length * 4.2;
  }
  if (shop.phone) {
    doc.text(`Phone: ${shop.phone}`, tx, ty, { align });
    ty += 4.2;
  }
  doc.setTextColor(0);
  y = Math.max(logoBottom, ty) + 3;
  doc.setDrawColor(180);
  doc.line(margin, y, pageW - margin, y);
  y += 8;

  // Bill meta
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text(`Bill No: ${bill.billNo}`, margin, y);
  doc.setFont("helvetica", "normal");
  doc.text(`Date: ${formatDate(bill.date)}  ${formatTime(bill.date)}`, pageW - margin, y, { align: "right" });
  y += 7;

  if (bill.customerName || bill.customerMobile) {
    doc.text(`Customer: ${bill.customerName || "—"}`, margin, y);
    if (bill.customerMobile) doc.text(`Mobile: ${bill.customerMobile}`, pageW - margin, y, { align: "right" });
    y += 7;
  }

  // Items table
  autoTable(doc, {
    startY: y + 2,
    margin: { left: margin, right: margin },
    head: [["Category", "Description", "Qty", "Price", "Total"]],
    body: (bill.items ?? []).map((it) => [
      it.categoryName ?? "-",
      it.description || "-",
      String(it.quantity),
      money(it.price),
      money(it.total),
    ]),
    headStyles: { fillColor: [79, 70, 229], textColor: 255 },
    styles: { fontSize: 10, cellPadding: 2.5 },
    columnStyles: {
      2: { halign: "center", cellWidth: 15 },
      3: { halign: "right", cellWidth: 32 },
      4: { halign: "right", cellWidth: 32 },
    },
  });

  // jspdf-autotable stores where the table ended on the doc instance
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // Start a new page if the payment block would run into the footer.
  const ensureSpace = (h: number) => {
    if (y + h > 262) {
      doc.addPage();
      y = 20;
    }
  };

  // Totals + payment summary
  const hasDiscount = bill.discountAmount > 0;
  ensureSpace(hasDiscount ? 56 : 40);
  const right = pageW - margin;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  if (hasDiscount) {
    doc.text(`Subtotal: ${money(subtotalOf(bill.total, bill.discountAmount))}`, right, y, { align: "right" });
    y += 6;
    doc.text(`Discount (${bill.discountPercent}%): - ${money(bill.discountAmount)}`, right, y, { align: "right" });
    y += 7;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(`Grand Total: ${money(bill.total)}`, right, y, { align: "right" });
  if (hasDiscount) {
    y += 6;
    doc.setFontSize(11);
    doc.setTextColor(21, 128, 61);
    doc.text(`You saved ${money(bill.discountAmount)} (${bill.discountPercent}%)`, right, y, { align: "right" });
    doc.setTextColor(0);
  }
  y += 7;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.setTextColor(21, 128, 61);
  doc.text(`${paidLabel(bill.amountDue)}: ${money(bill.amountPaid)}`, right, y, { align: "right" });
  doc.setTextColor(0);
  if (bill.amountDue > 0) {
    y += 6;
    doc.setFont("helvetica", "bold");
    doc.setTextColor(185, 28, 28);
    doc.text(`Balance Due: ${money(bill.amountDue)}`, right, y, { align: "right" });
    doc.setTextColor(0);
    doc.setFont("helvetica", "normal");
    if (bill.dueDate) {
      y += 5.5;
      doc.setFontSize(10);
      doc.text(`Due by: ${formatDate(bill.dueDate)}`, right, y, { align: "right" });
    }
  }
  y += 6;
  doc.setFontSize(10);
  doc.setTextColor(90);
  doc.text(`Payment status: ${PAYMENT_STATUS_LABELS[bill.paymentStatus as PaymentStatus] ?? bill.paymentStatus}`, pageW - margin, y, { align: "right" });
  doc.setTextColor(0);

  // Payment breakdown (each mode + amount)
  if (bill.payments.length > 0) {
    y += 6;
    ensureSpace(14 + bill.payments.length * 7);
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      tableWidth: 110,
      head: [["Payment", "Amount", "Note"]],
      body: bill.payments.map((p) => [p.mode, money(p.amount), p.note ?? ""]),
      headStyles: { fillColor: [107, 114, 128], textColor: 255 },
      styles: { fontSize: 9, cellPadding: 1.8 },
      columnStyles: { 1: { halign: "right", cellWidth: 30 } },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  }

  // Public order-tracking link
  const link = trackingUrl(bill.trackingToken);
  y += 10;
  ensureSpace(14);
  doc.setFontSize(10);
  doc.setTextColor(90);
  doc.text("Track your order status online:", margin, y);
  y += 5;
  doc.setTextColor(37, 99, 235);
  doc.textWithLink(link, margin, y, { url: link });
  doc.setTextColor(0);

  // Footer on every page
  for (let i = 1; i <= doc.getNumberOfPages(); i++) {
    doc.setPage(i);
    doc.setDrawColor(180);
    doc.line(margin, 270, pageW - margin, 270);
    doc.setFontSize(11);
    doc.setTextColor(110);
    doc.text("Thank you for your visit", pageW / 2, 277, { align: "center" });
  }

  return doc;
}

/**
 * Open the receipt PDF in a new tab. Pass a window opened synchronously in the click handler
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
