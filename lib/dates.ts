// Date helpers. Everything is based on the server's local timezone (set TZ env for the shop's zone).

const pad = (n: number) => String(n).padStart(2, "0");

/** Local YYYY-MM-DD */
export function toDateStr(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function monthStartStr(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
}

export function monthEndStr(d: Date = new Date()): string {
  return toDateStr(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

/** Start of a local day for a YYYY-MM-DD string */
export function dayStart(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

/** Exclusive end (start of next day) for a YYYY-MM-DD string */
export function dayEndExclusive(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d + 1, 0, 0, 0, 0);
}
