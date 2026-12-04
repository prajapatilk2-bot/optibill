import { findPaymentReference } from "@/lib/paymentReference";

/**
 * Reads a bank's WhatsApp alert and says whether MONEY CAME IN to the shop, and how much. Strict on purpose: only a credit counts.
 * Anything that is (or might be) money going OUT, a failure, a refund / reversal / interest / cashback, a collect REQUEST or a balance line is ignored.
 */
export interface BankCredit {
  amount: number;
  /** the payment reference (OB-XXXXXXXXXX-XXXXXX, the tr= of a QR / link) when the narration carries it */
  reference: string | null;
}

const CUR = "(?:rs\\.?|inr|₹)\\s*";
const NUM = "(\\d[\\d,]*(?:\\.\\d{1,2})?)";
const CREDIT_WORD = /\b(?:credited|received|deposited|cr)\b|credit of/i;
// money out / not a payment received. ("debited to" is NOT a credit: a debit is the account paying, never the shop receiving.)
const NOT_A_CREDIT = /\b(?:debited|debit|dr|withdrawn|withdrawal|sent to|sent from|paid to|transferred to|transfer to|spent|purchase|payment (?:of|to) .{0,40}(?:made|done|successful))\b|\b(?:fail(?:ed|ure)?|declin\w*|reject\w*|insufficient|cancel\w*|revers\w*|refund\w*|cashback|reward\w*|interest|offer|request\w*|collect|reminder|due|overdue|emi|otp|statement|will be|to be credited|expected|pending)\b/i;
// "Avl Bal Rs 12,345.00" and similar: the balance is not the payment
const BALANCE = new RegExp(`\\b(?:avl|avail(?:able)?|total|closing|clear)?\\.?\\s*bal(?:ance)?\\.?\\s*(?:is|:|-)?\\s*(?:${CUR})?\\d[\\d,]*(?:\\.\\d{1,2})?(?:\\s*(?:cr|dr))?`, "gi");

const toAmount = (s: string | undefined) => {
  const n = Number((s ?? "").replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 && n <= 10_000_000 ? Math.round(n * 100) / 100 : null;
};

export function parseBankCredit(raw: string | null | undefined): BankCredit | null {
  if (!raw) return null;
  const text = raw.replace(/\s+/g, " ").trim().slice(0, 1000);
  if (!text || NOT_A_CREDIT.test(text) || !CREDIT_WORD.test(text)) return null;
  const body = text.replace(BALANCE, " ");
  const patterns = [
    // "credited with Rs.500.00", "received ₹500", "credited by 500.00" (a bare number only when it has paise: a bare integer could be a reference number)
    new RegExp(`(?:credited|received|deposited)\\s+(?:(?:with|of|by|for)\\s+)?(?:${CUR}${NUM}|(\\d[\\d,]*\\.\\d{2})\\b)`, "i"),
    // "Rs.500 credited to a/c ...", "₹500 has been received"
    new RegExp(`${CUR}${NUM}\\s+(?:has been |is |was )?(?:successfully )?(?:credited|received|deposited)`, "i"),
    // "INR 500.00 credited" with something in between ("Rs 500 is credited to your a/c XX1234")
    new RegExp(`${CUR}${NUM}[^.]{0,60}?\\b(?:credited|received|deposited)\\b`, "i"),
    // "credit of Rs 500"
    new RegExp(`credit of\\s+${CUR}${NUM}`, "i"),
  ];
  for (const p of patterns) {
    const m = p.exec(body);
    const amount = m ? toAmount(m[1] ?? m[2]) : null;
    if (amount) return { amount, reference: findPaymentReference(text) };
  }
  return null;
}

/** Digits only, with the country code: a 10-digit Indian number becomes 91XXXXXXXXXX. Anything that is not 10-15 digits is dropped. */
export function normalizeBankNumbers(raw: string | null | undefined): string[] {
  const out: string[] = [];
  for (const part of String(raw ?? "").split(/[\s,;]+/)) {
    let d = part.replace(/\D/g, "");
    if (d.length === 10) d = `91${d}`;
    if (d.length >= 11 && d.length <= 15 && !out.includes(d)) out.push(d);
  }
  return out;
}
