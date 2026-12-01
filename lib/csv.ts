// Tiny CSV writer (no library). Output opens cleanly in Excel / Google Sheets.

/** Plain phone numbers / amounts (may start with + or -) are fine as they are. */
const PLAIN_NUMBER = /^[+-]?[\d\s().,-]+$/;

/** A cell starting with = @ (or a +/- that isn't a plain number) could run as a formula in a spreadsheet: neutralise it. */
function safe(text: string): string {
  if (/^[=@\t\r]/.test(text) || (/^[+-]/.test(text) && !PLAIN_NUMBER.test(text))) return `'${text}`;
  return text;
}

function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = typeof v === "number" ? String(Math.round(v * 100) / 100) : v instanceof Date ? v.toISOString() : String(v);
  if (typeof v === "string") s = safe(s);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Array of objects -> CSV text. `columns` fixes the order and the header names. Starts with a BOM so Excel reads UTF-8. */
export function toCsv<T extends Record<string, unknown>>(rows: T[], columns: (keyof T & string)[]): string {
  const lines = [columns.map((c) => cell(c)).join(",")];
  for (const r of rows) lines.push(columns.map((c) => cell(r[c])).join(","));
  return "﻿" + lines.join("\r\n") + "\r\n";
}
