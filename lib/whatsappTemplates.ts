import { rupees } from "@/lib/whatsapp";
import { statusLabel } from "@/lib/orderStatus";

// The short messages sent to customers by WhatsApp integration (pure text: safe for the browser and the server).
type Parts = { customerName?: string | null; billNumber: string; shopName: string; trackUrl: string };

const hello = (name?: string | null) => (name && name.trim() ? `Hello ${name.trim()}! 👋` : "Hello! 👋");

export function newBillMessage(p: Parts & { total: number; paid: number; due: number }): string {
  return [
    hello(p.customerName),
    `Bill ${p.billNumber} from ${p.shopName} has been created.`,
    `💰 Total: ${rupees(p.total)} | Paid: ${rupees(p.paid)} | Due: ${rupees(p.due)}`,
    `📄 Track & Download Bill: ${p.trackUrl}`, // one link: the public order page shows the status and has the "Download Bill (PDF)" button
    "Thank you! 😊",
  ].join("\n");
}

export function statusChangeMessage(p: Parts & { status: string }): string {
  return [
    hello(p.customerName),
    `Update on ${p.billNumber} from ${p.shopName}:`,
    `Status: ${statusLabel(p.status)} ✅`,
    `📦 Track: ${p.trackUrl}`,
  ].join("\n");
}
