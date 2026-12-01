import { formatDate } from "@/lib/format";

interface RxText {
  name: string;
  date: string;
  odSph: string | null; odCyl: string | null; odAxis: string | null; odAdd?: string | null;
  osSph: string | null; osCyl: string | null; osAxis: string | null; osAdd?: string | null;
  add?: string | null; pd?: string | null; pdFar?: string | null; pdNear?: string | null;
  lensType?: string | null; lensCoating?: string | null;
}

const v = (s: string | null | undefined) => (s && s.trim() ? s : "—");

/** WhatsApp text for a prescription: powers for both eyes, PD, lens recommendation and the shop's phone. */
export function prescriptionWhatsappText(rx: RxText, shop: { shopName: string; phone: string | null }): string {
  const eye = (tag: string, sph: string | null, cyl: string | null, axis: string | null, add: string | null | undefined) =>
    `${tag}: SPH ${v(sph)} CYL ${v(cyl)} AXIS ${v(axis)} ADD ${v(add)}`;
  const pd = rx.pdFar ?? rx.pd;
  const lens = [rx.lensType, rx.lensCoating].filter(Boolean).join(" - ");
  return [
    `Dear ${rx.name}, your prescription from ${shop.shopName} on ${formatDate(rx.date)}:`,
    eye("RE", rx.odSph, rx.odCyl, rx.odAxis, rx.odAdd ?? rx.add),
    eye("LE", rx.osSph, rx.osCyl, rx.osAxis, rx.osAdd ?? rx.add),
    `PD: ${pd ? `${pd}mm` : "—"}${rx.pdNear ? ` (near ${rx.pdNear}mm)` : ""}`,
    `Lens: ${lens || "—"}`,
    `For any queries, contact us at ${shop.phone || shop.shopName}.`,
  ].join("\n");
}
