/** UPI deep link used for the QR code: upi://pay?pa=…&pn=…&am=…&tn=Bill%20… (free, no payment gateway needed). */
export function upiLink(o: { upiId: string; upiName?: string | null; amount: number; billNo: string }): string {
  const params = [
    `pa=${encodeURIComponent(o.upiId)}`,
    `pn=${encodeURIComponent(o.upiName || o.upiId)}`,
    `am=${o.amount.toFixed(2)}`,
    "cu=INR",
    `tn=${encodeURIComponent(`Bill ${o.billNo}`)}`,
  ];
  return `upi://pay?${params.join("&")}`;
}

export const isValidUpiId = (v: string) => /^[a-zA-Z0-9._-]{2,}@[a-zA-Z][a-zA-Z0-9]{1,}$/.test(v);

/** How much a QR on this bill should ask for: the balance due, or else what was paid by UPI. 0 = no QR. */
export function upiQrAmount(bill: { amountDue: number; payments: { mode: string; amount: number }[] }): number {
  if (bill.amountDue > 0) return bill.amountDue;
  return Math.round(bill.payments.filter((p) => p.mode === "UPI").reduce((s, p) => s + p.amount, 0) * 100) / 100;
}

export const upiConfigured = (shop: { upiId: string | null; upiQrEnabled: boolean }) => !!shop.upiId && shop.upiQrEnabled;
