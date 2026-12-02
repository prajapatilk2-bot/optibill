import type { ShopInfo } from "@/lib/types";
import { formatDate, formatMoney as money } from "@/lib/format";
import { CHANNELS, CHANNEL_LABELS, type SalesReport } from "@/lib/salesReport";

// A4 report PDFs (Sales report, Expense report), built in the browser the same way as the bill PDF: jsPDF + autoTable with the embedded
// DejaVu Sans font (so ₹ prints). Reports can run to many pages: the table header repeats and every page is numbered.

const GRAY: [number, number, number] = [100, 100, 100];
const INK: [number, number, number] = [30, 30, 30];

async function start(shop: ShopInfo, title: string, rangeText: string) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const font = await import("@/lib/pdfFont"); // loaded only when a PDF is made
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const F = font.PDF_FONT_NAME;
  doc.addFileToVFS("DejaVuSans.ttf", font.PDF_FONT_REGULAR_BASE64);
  doc.addFileToVFS("DejaVuSans-Bold.ttf", font.PDF_FONT_BOLD_BASE64);
  doc.addFont("DejaVuSans.ttf", F, "normal");
  doc.addFont("DejaVuSans-Bold.ttf", F, "bold");
  doc.setFont(F, "normal");

  const pageW = doc.internal.pageSize.getWidth();
  const margin = 15;
  let y = 16;
  doc.setFont(F, "bold");
  doc.setFontSize(17);
  doc.setTextColor(...INK);
  doc.text(shop.shopName, pageW / 2, y, { align: "center" });
  y += 5.5;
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
  doc.line(margin, y, pageW - margin, y);
  y += 7;
  doc.setTextColor(...INK);
  doc.setFont(F, "bold");
  doc.setFontSize(13);
  doc.text(title, pageW / 2, y, { align: "center" });
  y += 5.5;
  doc.setFont(F, "normal");
  doc.setFontSize(10);
  doc.text(rangeText, pageW / 2, y, { align: "center" });
  y += 7;

  const lastY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  /** "Page 2 of 3" + the date it was made, on every page */
  const finish = () => {
    const n = doc.getNumberOfPages();
    const pageH = doc.internal.pageSize.getHeight();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setFont(F, "normal");
      doc.setFontSize(8);
      doc.setTextColor(...GRAY);
      doc.text(`Page ${i} of ${n}`, pageW - margin, pageH - 8, { align: "right" });
      doc.text(`${shop.shopName} · generated ${formatDate(new Date().toISOString())}`, margin, pageH - 8);
    }
  };
  return { doc, autoTable, F, pageW, margin, y, lastY, finish };
}

const rangeOf = (from: string, to: string) => (from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`);

/** Expense report: Date | Expense Name | Amount | Note, with the total at the bottom. */
export async function buildExpensePdf(shop: ShopInfo, range: { from: string; to: string }, expenses: { date: string; name: string; amount: number; note: string | null }[], total: number) {
  const { doc, autoTable, F, margin, y, finish } = await start(shop, "EXPENSE REPORT", rangeOf(range.from, range.to));
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin, bottom: 18 },
    head: [["Date", "Expense Name", "Amount", "Note"]],
    body: expenses.map((x) => [formatDate(x.date), x.name, money(x.amount), x.note || "—"]),
    foot: [["", `Total (${expenses.length} expense${expenses.length === 1 ? "" : "s"})`, money(total), ""]],
    showFoot: "lastPage",
    headStyles: { fillColor: [79, 70, 229], textColor: 255, fontStyle: "bold", font: F },
    footStyles: { fillColor: [243, 244, 246], textColor: INK, fontStyle: "bold", font: F },
    styles: { font: F, fontSize: 9, cellPadding: 2 },
    columnStyles: { 0: { cellWidth: 26 }, 2: { halign: "right", cellWidth: 30 } },
    didParseCell: (d) => {
      if (d.column.index === 2 && (d.section === "head" || d.section === "foot")) d.cell.styles.halign = "right";
    },
  });
  finish();
  return doc;
}

/** Sales report: a table of the bills, the summary, and the payment method breakdown. */
export async function buildSalesPdf(shop: ShopInfo, report: SalesReport) {
  const { doc, autoTable, F, pageW, margin, y, lastY, finish } = await start(shop, "SALES REPORT", rangeOf(report.from, report.to));
  const s = report.summary;
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin, bottom: 18 },
    head: [["Bill No", "Date", "Customer", "Total", "Paid", "Balance", "Paid by"]],
    body: report.rows.map((r) => [r.billNo, formatDate(r.date), r.customerName || "Walk-in", money(r.total), money(r.paid), money(r.balance), r.methods]),
    foot: [[`Total: ${s.bills} bill${s.bills === 1 ? "" : "s"}`, "", "", money(s.total), money(s.collected), money(s.outstanding), ""]],
    showFoot: "lastPage",
    headStyles: { fillColor: [79, 70, 229], textColor: 255, fontStyle: "bold", font: F },
    footStyles: { fillColor: [243, 244, 246], textColor: INK, fontStyle: "bold", font: F },
    styles: { font: F, fontSize: 8, cellPadding: 1.8 },
    columnStyles: { 0: { cellWidth: 29 }, 1: { cellWidth: 22 }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" } },
    didParseCell: (d) => {
      if (d.column.index >= 3 && d.column.index <= 5 && (d.section === "head" || d.section === "foot")) d.cell.styles.halign = "right";
      if (d.section === "body" && d.column.index === 5 && Number(report.rows[d.row.index]?.balance) > 0) d.cell.styles.textColor = [185, 28, 28];
    },
  });

  // summary + breakdown (kept together: moved to a new page when they would not fit)
  let yy = lastY() + 8;
  if (yy + 46 > doc.internal.pageSize.getHeight() - 18) {
    doc.addPage();
    yy = 20;
  }
  doc.setFont(F, "bold");
  doc.setFontSize(11);
  doc.setTextColor(...INK);
  doc.text("Summary", margin, yy);
  yy += 5;
  autoTable(doc, {
    startY: yy,
    margin: { left: margin, right: pageW / 2 + 4 },
    body: [["Total bills", String(s.bills)], ["Total amount", money(s.total)], ["Total collected", money(s.collected)], ["Total outstanding", money(s.outstanding)]],
    theme: "plain",
    styles: { font: F, fontSize: 9, cellPadding: 1.4 },
    columnStyles: { 1: { halign: "right", fontStyle: "bold" } },
  });
  const afterSummary = lastY();
  autoTable(doc, {
    startY: yy,
    margin: { left: pageW / 2 + 4, right: margin },
    head: [["Payment method", "Received"]],
    body: CHANNELS.filter((c) => s.byChannel[c] > 0 || c === "cash" || c === "upi" || c === "online" || c === "cod").map((c) => [CHANNEL_LABELS[c], money(s.byChannel[c])]),
    headStyles: { fillColor: [107, 114, 128], textColor: 255, fontStyle: "bold", font: F },
    styles: { font: F, fontSize: 9, cellPadding: 1.4 },
    columnStyles: { 1: { halign: "right" } },
    didParseCell: (d) => {
      if (d.section === "head" && d.column.index === 1) d.cell.styles.halign = "right";
    },
  });
  void afterSummary;
  finish();
  return doc;
}
