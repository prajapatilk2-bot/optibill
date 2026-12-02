/** UPI deep link used for the QR code: upi://pay?pa=…&pn=…&am=…&tn=Bill%20… (free, no payment gateway needed). */
export function upiLink(o: { upiId: string; upiName?: string | null; amount: number; billNo?: string; note?: string }): string {
  const params = [
    `pa=${encodeURIComponent(o.upiId)}`,
    `pn=${encodeURIComponent(o.upiName || o.upiId)}`,
    `am=${o.amount.toFixed(2)}`,
    "cu=INR",
    ...(o.note ? [`tn=${encodeURIComponent(o.note)}`] : o.billNo ? [`tn=${encodeURIComponent(`Bill ${o.billNo}`)}`] : []),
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

export interface UpiSlot {
  slot: 1 | 2;
  id: string | null;
  name: string | null;
  qr: string | null; // the shop's own QR image (data URL)
}

type UpiShop = { upiId: string | null; upiName: string | null; upiId2?: string | null; upiName2?: string | null; upiQr1?: string | null; upiQr2?: string | null; upiQrEnabled: boolean };

/** The UPI slots that have something in them (a UPI ID and/or an uploaded QR image). */
export function upiSlots(shop: UpiShop): UpiSlot[] {
  const all: UpiSlot[] = [
    { slot: 1, id: shop.upiId, name: shop.upiName, qr: shop.upiQr1 ?? null },
    { slot: 2, id: shop.upiId2 ?? null, name: shop.upiName2 ?? null, qr: shop.upiQr2 ?? null },
  ];
  return all.filter((s) => s.id || s.qr);
}

/** "Show UPI on bills" is on and at least one UPI slot is filled in. */
export const upiShown = (shop: UpiShop) => shop.upiQrEnabled && upiSlots(shop).length > 0;

/** "data:image/png;base64,…" -> the format jsPDF's addImage wants */
export const imageFormat = (dataUrl: string): "PNG" | "JPEG" => (/^data:image\/png/i.test(dataUrl) ? "PNG" : "JPEG");

export interface QrOption {
  slot: 1 | 2;
  image: string; // data URL
  label: string;
}

/** The uploaded QR images in the order to show them: the primary first, then the backup (only slots that have an image). */
export function upiQrOptions(shop: { upiQr1?: string | null; upiQr2?: string | null; upiQrPrimary?: 1 | 2; upiQr1Label?: string | null; upiQr2Label?: string | null }): QrOption[] {
  const one: QrOption | null = shop.upiQr1 ? { slot: 1, image: shop.upiQr1, label: shop.upiQr1Label?.trim() || "Main QR" } : null;
  const two: QrOption | null = shop.upiQr2 ? { slot: 2, image: shop.upiQr2, label: shop.upiQr2Label?.trim() || "Backup QR" } : null;
  const list = shop.upiQrPrimary === 2 ? [two, one] : [one, two];
  return list.filter((x): x is QrOption => x !== null);
}

/**
 * The UPI details used to take a payment on the public tracking page (balance / delivery): the shop's primary slot, else the other one.
 * null = the shop has no UPI ID and no QR image, so UPI isn't offered. This does NOT depend on the "Show UPI on bills" switch: that
 * switch only controls the QR printed on bills; a shop that has entered a UPI ID can be paid by it from the tracking page.
 */
export function paymentUpi(shop: UpiShop & { upiQrPrimary?: 1 | 2; upiQr1Label?: string | null; upiQr2Label?: string | null }): { id: string | null; name: string | null; qrImage: string | null } | null {
  const id = (shop.upiQrPrimary === 2 ? shop.upiId2 || shop.upiId : shop.upiId || shop.upiId2) || null;
  const name = (shop.upiQrPrimary === 2 ? shop.upiName2 || shop.upiName : shop.upiName || shop.upiName2) || null;
  const qrImage = upiQrOptions(shop)[0]?.image ?? null;
  return id || qrImage ? { id, name, qrImage } : null;
}

/**
 * Android deep links that open one named UPI app directly. A plain upi:// link can be grabbed by whichever app registered for it
 * (WhatsApp Business does on some phones), so these name the app's package. `query` = pa=…&pn=…&am=…&cu=INR&tn=… (same as upi://pay?).
 * (The QR code keeps the plain upi:// link: that is what scanner apps expect.)
 */
export function upiAppLinks(upiLinkUrl: string): { phonepe: string; gpay: string; paytm: string; other: string } {
  const query = upiLinkUrl.slice(upiLinkUrl.indexOf("?") + 1);
  const intent = (scheme: string, pkg: string) => `intent://pay?${query}#Intent;scheme=${scheme};package=${pkg};end`;
  return {
    phonepe: intent("upi", "com.phonepe.app"),
    gpay: intent("upi", "com.google.android.apps.nbu.paisa.user"),
    paytm: intent("paytm", "net.one97.paytm"),
    other: upiLinkUrl,
  };
}
