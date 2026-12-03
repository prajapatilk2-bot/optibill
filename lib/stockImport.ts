import * as XLSX from "xlsx";

/** The columns of the stock import sheet, in order. */
export const STOCK_TEMPLATE_HEADERS = ["Name", "Category", "Subcategory", "Variant", "Quantity", "Cost Price (₹)", "Selling Price (₹)", "Supplier", "Low Stock Alert"] as const;
export const MAX_IMPORT_ROWS = 500;
/** Text that marks a row as an example / note (the template's own sample rows are skipped on upload). */
export const SAMPLE_PREFIX = /^(example|note)\s*:/i;

/** The template: header, two example rows (shown in the format the importer reads) and a note. */
export function stockTemplateBuffer(): Buffer {
  const rows: (string | number)[][] = [
    [...STOCK_TEMPLATE_HEADERS],
    ["Example: Ray-Ban Aviator RB3025", "Frame", "Branded", "Gold", 10, 1800, 3500, "Vision Suppliers", 3],
    ["Example: Blue Cut Lens 1.60", "Lens", "Single Vision", "Index 1.60", 25, 250, 600, "", 5],
    ["Note: Leave Supplier blank if not applicable. Category, Subcategory and Variant must already exist (Settings → Categories). Delete these example and note rows before uploading.", "", "", "", "", "", "", "", ""],
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [{ wch: 34 }, { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 10 }, { wch: 16 }, { wch: 18 }, { wch: 18 }, { wch: 16 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Stock");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export interface ImportRow {
  row: number; // the row number in the sheet (1 = header)
  name: string;
  category: string;
  subcategory: string;
  variant: string;
  quantity: unknown;
  cost: unknown;
  selling: unknown;
  low: unknown;
}

/** Reads the first sheet (xlsx, xls or csv). Columns are found by their header names (any order), falling back to the template's order. */
export function readImportSheet(buf: Buffer): ImportRow[] {
  const wb = XLSX.read(buf, { type: "buffer", cellFormula: false, cellHTML: false, cellStyles: false, cellDates: false });
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) return [];
  const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "", blankrows: true, raw: true });
  const head = (grid[0] ?? []).map((h) => String(h ?? "").trim().toLowerCase());
  const find = (...keys: string[]) => head.findIndex((h) => keys.some((k) => h.startsWith(k)));
  const col = {
    name: find("name", "product"),
    category: find("category"),
    subcategory: find("subcategory", "sub category", "sub-category"),
    variant: find("variant"),
    quantity: find("quantity", "qty", "stock"),
    cost: find("cost"),
    selling: find("selling", "price"),
    low: find("low"),
  };
  // a sheet with a header row is read by its header names (a column that is not there is simply empty); one without recognisable headers uses the template's order
  const headed = col.name >= 0 || col.category >= 0;
  const at = (r: unknown[], i: number, fallback: number) => (i >= 0 ? r[i] : headed ? undefined : r[fallback]);
  const out: ImportRow[] = [];
  for (let i = 1; i < grid.length; i++) {
    const r = grid[i] ?? [];
    out.push({
      row: i + 1,
      name: String(at(r, col.name, 0) ?? "").trim(),
      category: String(at(r, col.category, 1) ?? "").trim(),
      subcategory: String(at(r, col.subcategory, 2) ?? "").trim(),
      variant: String(at(r, col.variant, 3) ?? "").trim(),
      quantity: at(r, col.quantity, 4),
      cost: at(r, col.cost, 5),
      selling: at(r, col.selling, 6),
      low: at(r, col.low, 8),
    });
  }
  return out;
}
