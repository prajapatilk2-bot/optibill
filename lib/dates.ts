// Date helpers. Servers like Vercel always run in UTC, so the shop's timezone is explicit here
// instead of relying on the machine's clock. Default: India. (Optional override: NEXT_PUBLIC_APP_TIMEZONE)
export const APP_TIMEZONE = process.env.NEXT_PUBLIC_APP_TIMEZONE || "Asia/Kolkata";

const pad = (n: number) => String(n).padStart(2, "0");

/** Calendar fields (year, month 1-12, day, hour, minute, second) of an instant in the shop timezone. */
function zonedParts(d: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: APP_TIMEZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), mi: get("minute"), s: get("second") };
}

/** Shop-timezone YYYY-MM-DD */
export function toDateStr(d: Date = new Date()): string {
  const p = zonedParts(d);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

export function monthStartStr(d: Date = new Date()): string {
  const p = zonedParts(d);
  return `${p.y}-${pad(p.m)}-01`;
}

export function monthEndStr(d: Date = new Date()): string {
  const p = zonedParts(d);
  return `${p.y}-${pad(p.m)}-${pad(new Date(Date.UTC(p.y, p.m, 0)).getUTCDate())}`;
}

/** The instant at which the given shop-timezone calendar day (YYYY-MM-DD) begins. */
export function dayStart(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  const wallAsUtc = Date.UTC(y, m - 1, d);
  // Find the timezone's offset at that moment (done twice so DST edges settle).
  let guess = wallAsUtc;
  for (let i = 0; i < 2; i++) {
    const p = zonedParts(new Date(guess));
    const shown = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
    guess -= shown - wallAsUtc;
  }
  return new Date(guess);
}

/** Exclusive end (start of the next day) for a YYYY-MM-DD string */
export function dayEndExclusive(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return dayStart(new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10));
}
