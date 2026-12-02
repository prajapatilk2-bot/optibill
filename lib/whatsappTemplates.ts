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
  if (p.status === "OUT_FOR_DELIVERY") {
    const name = p.customerName?.trim();
    // The emoji are written as code points: the production minifier folds this message into one template literal and turns a
    // literal 😊 into the text "\\uD83D\\uDE0A" (seen in the compiled bundle), so they must not be plain characters here.
    const scooter = String.fromCodePoint(0x1f6f5), box = String.fromCodePoint(0x1f4e6), smile = String.fromCodePoint(0x1f60a);
    return [
      `${name ? `Hello ${name}!` : "Hello!"} ${scooter} Your order from ${p.shopName} is out for delivery.`,
      "Our delivery person is on the way!",
      `${box} Track: ${p.trackUrl}`,
      `Thank you! ${smile}`,
    ].join("\n");
  }
  return [
    hello(p.customerName),
    `Update on ${p.billNumber} from ${p.shopName}:`,
    `Status: ${statusLabel(p.status)} ✅`,
    `📦 Track: ${p.trackUrl}`,
  ].join("\n");
}
