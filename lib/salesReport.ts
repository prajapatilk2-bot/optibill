import { readPayments, round2, type PaymentEntry } from "@/lib/payments";

// Sales report helpers: how a bill's payments are grouped by the way the money came in. Pure (server and browser).

export const CHANNELS = ["cash", "upi", "online", "cod", "card", "other"] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_LABELS: Record<Channel, string> = { cash: "Cash", upi: "UPI", online: "Online (link)", cod: "COD", card: "Card", other: "Other" };

/** One payment -> its channel: UPI paid from the tracking link (and confirmed by the shop) is "online"; cash collected on delivery is "cod". */
export function channelOf(p: PaymentEntry): Channel {
  if (p.mode === "UPI") return p.source === "tracking_link" ? "online" : "upi";
  if (p.mode === "Cash") return p.channel === "cod" ? "cod" : "cash";
  return p.mode === "Card" ? "card" : "other";
}

export type Buckets = Record<Channel, number>;
export const emptyBuckets = (): Buckets => ({ cash: 0, upi: 0, online: 0, cod: 0, card: 0, other: 0 });

/** Money by channel for a bill's stored payments (JSON). */
export function bucketsOf(paymentsJson: unknown): Buckets {
  const b = emptyBuckets();
  for (const p of readPayments(paymentsJson)) b[channelOf(p)] = round2(b[channelOf(p)] + p.amount);
  return b;
}

/** "Cash, UPI": the channels a bill was paid with ("—" when nothing was paid). */
export const methodsText = (b: Buckets) => CHANNELS.filter((c) => b[c] > 0).map((c) => CHANNEL_LABELS[c]).join(", ") || "—";

export interface SalesRow {
  id: number;
  billNo: string;
  date: string;
  customerName: string | null;
  total: number;
  paid: number;
  balance: number;
  methods: string;
}
export interface SalesSummary {
  bills: number;
  total: number;
  collected: number;
  outstanding: number;
  byChannel: Buckets;
}
export interface SalesReport {
  from: string;
  to: string;
  rows: SalesRow[];
  summary: SalesSummary;
}
