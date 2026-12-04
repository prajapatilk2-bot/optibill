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
  id: string;
  name: string | null;
}

type UpiShop = { upiId: string | null; upiName: string | null; upiId2?: string | null; upiName2?: string | null; upiQrEnabled: boolean };

/** The UPI slots that have a UPI ID. (There are no uploaded QR images any more: every QR is drawn from the UPI ID when it is asked for.) */
export function upiSlots(shop: UpiShop): UpiSlot[] {
  const all = [
    { slot: 1 as const, id: shop.upiId, name: shop.upiName },
    { slot: 2 as const, id: shop.upiId2 ?? null, name: shop.upiName2 ?? null },
  ];
  return all.filter((s): s is UpiSlot => !!s.id);
}

/** "Show UPI on bills" is on and at least one UPI ID is set. */
export const upiShown = (shop: UpiShop) => shop.upiQrEnabled && upiSlots(shop).length > 0;

/** "data:image/png;base64,…" -> the format jsPDF's addImage wants */
export const imageFormat = (dataUrl: string): "PNG" | "JPEG" => (/^data:image\/png/i.test(dataUrl) ? "PNG" : "JPEG");

export interface QrOption {
  slot: 1 | 2;
  /** the address of the picture: GET /api/shop/1/qr?slot=N draws it fresh (never stored, never cached) */
  src: string;
  label: string;
}

/** The shop's counter QR(s), primary first: <img src> addresses, not images. (No amount in them: it is the shop's own UPI ID QR.) */
export function staticQrOptions(shop: UpiShop & { upiQrPrimary?: 1 | 2 }): QrOption[] {
  const list: QrOption[] = upiSlots(shop).map((s) => ({ slot: s.slot, src: `/api/shop/1/qr?slot=${s.slot}`, label: s.name?.trim() || (s.slot === 1 ? "Main UPI" : "Backup UPI") }));
  return shop.upiQrPrimary === 2 ? [...list].reverse() : list;
}

/**
 * The UPI details used to take a payment on the public tracking page (balance / delivery): the shop's primary slot, else the other one.
 * null = the shop has no UPI ID, so UPI isn't offered. This does NOT depend on the "Show UPI on bills" switch: that
 * switch only controls the QR printed on bills; a shop that has entered a UPI ID can be paid by it from the tracking page.
 */
export function paymentUpi(shop: UpiShop & { upiQrPrimary?: 1 | 2 }): { id: string; name: string | null } | null {
  const id = (shop.upiQrPrimary === 2 ? shop.upiId2 || shop.upiId : shop.upiId || shop.upiId2) || null;
  const name = (shop.upiQrPrimary === 2 ? shop.upiName2 || shop.upiName : shop.upiName || shop.upiName2) || null;
  return id ? { id, name } : null;
}

/**
 * Links that open one named UPI app straight away, per platform. The SHOP's UPI ID is always the recipient (pa=). `ref` is the note (tn=) the shop
 * looks for in its UPI app; when the customer typed their own UPI ID it goes into the note, never into pa=: "From:<customer UPI>-Bill-<ref>".
 *  - Android: intent:// links naming the app's package (a plain upi:// link can be grabbed by any app, e.g. WhatsApp Business)
 *  - iOS: the apps' own schemes (phonepe://, tez://, paytmmp://), which Safari opens directly
 *  - upi: the universal link (the phone's own app chooser); the QR code uses it too
 */
export function buildUpiLinks(upiId: string, shopName: string, amount: number, ref: string, customerUpiId?: string | null, tr?: string | null, callbackBase?: string | null) {
  const note = customerUpiId ? `From:${customerUpiId}-Bill-${ref}` : ref;
  // tr= is this payment's own transaction reference (an advance payment request has one); it shows in the UPI app / bank statement
  const base = `pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(shopName || upiId)}&am=${amount.toFixed(2)}&cu=INR${tr ? `&tr=${encodeURIComponent(tr)}` : ""}&tn=${encodeURIComponent(note)}${tr && callbackBase ? `&url=${encodeURIComponent(callbackUrl(callbackBase, tr))}` : ""}`;
  return {
    phonePeAndroid: `intent://pay?${base}#Intent;scheme=upi;package=com.phonepe.app;end`,
    gpayAndroid: `intent://upi/pay?${base}#Intent;scheme=tez;package=com.google.android.apps.nbu.paisa.user;end`,
    paytmAndroid: `intent://pay?${base}#Intent;scheme=paytmmp;package=net.one97.paytm;end`,
    phonePeIOS: `phonepe://pay?${base}`,
    gpayIOS: `tez://upi/pay?${base}`,
    paytmIOS: `paytmmp://pay?${base}`,
    upi: `upi://pay?${base}`,
  };
}

export type UpiApp = "phonepe" | "gpay" | "paytm" | "other";
export type UpiPlatform = "android" | "ios" | "desktop";

/** The link for one app on one platform. Desktop has no UPI apps: the universal link is all there is. */
export function upiLinkFor(links: ReturnType<typeof buildUpiLinks>, app: UpiApp, platform: UpiPlatform): string {
  if (app === "other" || platform === "desktop") return links.upi;
  const ios = platform === "ios";
  return app === "phonepe" ? (ios ? links.phonePeIOS : links.phonePeAndroid) : app === "gpay" ? (ios ? links.gpayIOS : links.gpayAndroid) : ios ? links.paytmIOS : links.paytmAndroid;
}

/**
 * The link inside a payment QR drawn by the server (GET /api/pending-payment/<id>/qr, /api/track/<code>/qr): the shop's UPI ID, the amount, and the
 * payment's own reference in tr=. Nothing here is stored anywhere: the QR is made from live data each time it is asked for.
 */
export function paymentQrLink(o: { upiId: string; shopName: string; amount: number; reference: string; callbackBase?: string | null }): string {
  return `upi://pay?pa=${encodeURIComponent(o.upiId)}&pn=${encodeURIComponent(o.shopName || o.upiId)}&am=${o.amount.toFixed(2)}&cu=INR&tr=${encodeURIComponent(o.reference)}&tn=OptiBill${o.callbackBase ? `&url=${encodeURIComponent(callbackUrl(o.callbackBase, o.reference))}` : ""}`;
}

/** A new advance-payment reference: OB-<last 10 characters of the request id>-<6 random>, upper case (a UPI tr= is at most 35 characters, letters and digits). */
export function newPaymentReference(id: string): string {
  const tail = id.replace(/[^a-z0-9]/gi, "").slice(-10).toUpperCase();
  const rand = Array.from({ length: 6 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
  return `OB-${tail}-${rand}`;
}

/**
 * The url= of a payment QR / link: where a UPI app MAY open after paying (the UPI format calls it an info link; whether an app opens it is up to the app).
 * It is only an ALERT for the shop ("check your UPI app"): anyone who has the link can open it, so it can never confirm a payment.
 */
export const callbackUrl = (base: string, reference: string) => `${base.replace(/\/+$/, "")}/api/upi/callback?ref=${encodeURIComponent(reference)}`;
