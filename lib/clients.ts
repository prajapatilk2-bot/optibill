import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { HttpError, requiredStr, str } from "@/lib/http";
import { optionalText, parseEmail } from "@/lib/users";
import { isValidUpiId } from "@/lib/upi";
import { getShop } from "@/lib/shop";
import { smtpConfigured, sendMail } from "@/lib/mail";
import { sendWhatsAppDetailed } from "@/lib/whatsappServer";
import {
  DURATIONS, PLANS, TRIAL_DAYS, addDaysStr, addMonthsStr, daysLeftUntil, endFromDateStr, endToDateStr, type ClientStatus, type Duration,
} from "@/lib/subscriptionDates";

export const newLicenseKey = () => randomUUID();

/** "+91 98765 43210" / "9876543210" -> "+919876543210" (a bare 10-digit number is an Indian mobile) */
export function parsePhone(raw: unknown, label: string): string {
  let digits = requiredStr(raw, label).replace(/\D/g, "");
  if (digits.length === 10) digits = "91" + digits;
  if (digits.length < 10 || digits.length > 15) throw new HttpError(400, `${label}: enter a valid number with country code`);
  return `+${digits}`;
}

export function parseDeploymentUrlForUpdate(raw: unknown): string {
  return parseDeploymentUrl(raw);
}

function parseDeploymentUrl(raw: unknown): string {
  const s = requiredStr(raw, "Deployment URL");
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error();
    return u.origin;
  } catch {
    throw new HttpError(400, "Enter the client's website address, like https://their-shop.vercel.app");
  }
}

/** Optional store details that are applied to the client's Settings the first time their deployment checks in. */
export function parsePrefill(raw: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: Record<string, string> = {};
  const put = (key: string, v: unknown, max: number, label: string) => {
    const t = optionalText(v, max, label);
    if (t) out[key] = t;
  };
  put("shopName", r.shopName, 80, "Store name");
  put("address", r.address, 500, "Address");
  put("gstNumber", r.gstNumber, 30, "GST number");
  put("upiName", r.upiName, 60, "UPI name");
  put("phone", r.phone, 30, "WhatsApp number");
  const upi = optionalText(r.upiId, 80, "UPI ID");
  if (upi) {
    if (!isValidUpiId(upi)) throw new HttpError(400, "Enter a valid UPI ID, like shopname@upi");
    out.upiId = upi;
  }
  if (out.gstNumber) out.gstNumber = out.gstNumber.toUpperCase();
  return Object.keys(out).length > 0 ? out : Prisma.JsonNull;
}

export function parseCustomDate(v: unknown, label = "Expiry date"): string {
  const s = str(v);
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new HttpError(400, `${label}: choose a date`);
  return s;
}

/** Create-form body -> client data (without id / licence key). */
export function parseNewClient(body: Record<string, unknown>) {
  const plan = typeof body.plan === "string" && (PLANS as readonly string[]).includes(body.plan) ? body.plan : "BASIC";
  const trial = body.trial === true;
  let endStr: string;
  if (trial) endStr = addDaysStr(TRIAL_DAYS - 1); // today counts as day 1
  else {
    const duration = body.duration as Duration;
    const d = DURATIONS.find((x) => x.value === duration);
    if (!d) throw new HttpError(400, "Choose the subscription duration");
    endStr = duration === "custom" ? parseCustomDate(body.customDate) : addMonthsStr(d.months);
  }
  const ownerEmail = parseEmail(body.ownerEmail);
  if (!ownerEmail) throw new HttpError(400, "Owner email is required");
  return {
    shopName: requiredStr(body.shopName, "Shop name").slice(0, 80),
    ownerName: requiredStr(body.ownerName, "Owner name").slice(0, 80),
    ownerEmail,
    ownerPhone: parsePhone(body.ownerPhone, "Owner phone"),
    deploymentUrl: parseDeploymentUrl(body.deploymentUrl),
    plan,
    status: trial ? "TRIAL" : "ACTIVE",
    subscriptionEnd: endFromDateStr(endStr),
    notes: optionalText(body.notes, 2000, "Notes"),
    settingsPrefill: parsePrefill(body.settings),
  };
}

export async function logClient(clientId: string, action: string, detail?: string, tx: Prisma.TransactionClient = prisma) {
  await tx.clientLog.create({ data: { clientId, action, detail: detail ?? null } });
}

/** A client as the admin screens need it: effective status, days left, last valid day. */
export function clientView<T extends { status: string; subscriptionEnd: Date; licenseKey: string }>(c: T, now = new Date()) {
  const end = c.subscriptionEnd;
  return { ...c, subscriptionEnd: end.toISOString(), endDate: endToDateStr(end), daysLeft: daysLeftUntil(end, now) ?? 0, effectiveStatus: effStatus(c, now) };
}
const effStatus = (c: { status: string; subscriptionEnd: Date }, now: Date): ClientStatus =>
  c.status === "SUSPENDED" ? "SUSPENDED" : c.subscriptionEnd.getTime() <= now.getTime() ? "EXPIRED" : c.status === "TRIAL" ? "TRIAL" : "ACTIVE";

// ---------------------------------------------------------------- renewal reminders
export interface ReminderResult {
  whatsapp: "sent" | "failed" | "skipped";
  whatsappError?: string;
  email: "sent" | "failed" | "skipped";
}

/** WhatsApp (through this deployment's WhatsApp server) + email, telling the owner when the subscription ends. */
export async function sendRenewalReminder(client: { ownerName: string; ownerEmail: string; ownerPhone: string; subscriptionEnd: Date; shopName: string }): Promise<ReminderResult> {
  const business = (process.env.VENDOR_BUSINESS_NAME ?? "").trim() || (await getShop()).shopName;
  const date = endToDateStr(client.subscriptionEnd);
  const pretty = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const text = `Hi ${client.ownerName}, your OptiBill subscription expires on ${pretty}. Reply to renew. - ${business}`;

  const out: ReminderResult = { whatsapp: "skipped", email: "skipped" };
  if (client.ownerPhone) {
    const r = await sendWhatsAppDetailed(client.ownerPhone, text);
    out.whatsapp = r.ok ? "sent" : "failed";
    if (!r.ok) out.whatsappError = r.error;
  }
  if (client.ownerEmail && smtpConfigured()) {
    try {
      await sendMail({
        to: client.ownerEmail,
        subject: `Your OptiBill subscription expires on ${pretty}`,
        text,
        html: `<p>Hi ${esc(client.ownerName)},</p><p>Your OptiBill subscription for <b>${esc(client.shopName)}</b> expires on <b>${esc(pretty)}</b>.</p><p>Reply to this message to renew.</p><p>— ${esc(business)}</p>`,
      });
      out.email = "sent";
    } catch {
      out.email = "failed";
    }
  }
  return out;
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

