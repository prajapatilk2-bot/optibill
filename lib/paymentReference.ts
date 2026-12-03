/**
 * The payment reference that goes into a UPI QR / link as tr= (see newPaymentReference in lib/upi.ts): OB-<10 letters/digits>-<6 letters/digits>.
 * A bank's credit message (a notification on the shop's phone, a WhatsApp or e-mail alert) often repeats it in the narration, and then it identifies the
 * payment exactly, much better than the amount alone. Banks vary the spelling a little: lower case and spaces / underscores / dots in place of the
 * dashes are accepted here.
 */
export function findPaymentReference(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = /\bOB[-_ .]?([A-Z0-9]{10})[-_ .]?([A-Z2-9]{6})\b/i.exec(text);
  return m ? `OB-${m[1].toUpperCase()}-${m[2].toUpperCase()}` : null;
}
