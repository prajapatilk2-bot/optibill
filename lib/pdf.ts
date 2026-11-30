import type { Bill } from "@/lib/types";
import { formatDate, formatTime } from "@/lib/format";

const SHOP_NAME = "Optical Shop";

// jsPDF's built-in fonts have no ₹ glyph, so the PDF uses "Rs.".
const money = (n: number) =>
  `Rs. ${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Build an A4 receipt for a bill (client-side only). */
export async function buildBillPdf(bill: Bill) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 15;
  let y = 20;

  // Header
  doc.setFont("helvetica", "bold");
  doc.setFontSize(22);
  doc.text(SHOP_NAME, pageW / 2, y, { align: "center" });
  y += 7;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(110);
  doc.text("Receipt", pageW / 2, y, { align: "center" });
  doc.setTextColor(0);
  y += 5;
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

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(`Grand Total: ${money(bill.total)}`, pageW - margin, y, { align: "right" });
  y += 7;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(`Payment Mode: ${bill.paymentMode}`, pageW - margin, y, { align: "right" });

  // Footer
  doc.setDrawColor(180);
  doc.line(margin, 270, pageW - margin, 270);
  doc.setFontSize(11);
  doc.setTextColor(110);
  doc.text("Thank you for your visit", pageW / 2, 277, { align: "center" });

  return doc;
}

/**
 * Open the receipt PDF in a new tab. Pass a window opened synchronously in the click handler
 * (before any await) so browsers don't treat it as a blocked popup. Falls back to a download.
 */
export async function openBillPdf(bill: Bill, target?: Window | null) {
  const doc = await buildBillPdf(bill);
  const url = URL.createObjectURL(doc.output("blob"));
  if (target && !target.closed) {
    target.location.href = url;
  } else if (!window.open(url, "_blank")) {
    doc.save(`bill-${bill.billNo}.pdf`);
  }
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
}
