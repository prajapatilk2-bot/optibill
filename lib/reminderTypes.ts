// Reminder shapes and constants (pure: safe for the browser and the server).

export interface DueCustomer {
  id: number;
  name: string;
  mobileMasked: string;
  lastVisit: string; // ISO
  lastReminderSentAt: string | null;
  daysSinceVisit: number;
  daysOverdue: number; // days past the minimum (e.g. 19 = 19 days after the 365th day)
}

/** "9876543210" / "+91 98765 43210" -> "98765XXXXX": the first 5 digits only (the team never needs the full number on screen) */
export function maskMobile(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.length > 10 && d.startsWith("91")) d = d.slice(-10);
  if (d.length < 6) return "XXXXX";
  return d.slice(0, 5) + "X".repeat(d.length - 5);
}

export const REMIND_AFTER_OPTIONS = [7, 14, 30, 60, 90] as const; // "not reminded in the last N days"
export const MIN_VISIT_OPTIONS = [180, 270, 365, 545, 730] as const; // "minimum days since last visit"

