import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/secretBox";
import { assertPublicHost, parseServerUrl } from "@/lib/whatsappUrl";
import { whatsappNumber } from "@/lib/whatsapp";

// Talks to the WhatsApp server (see /whatsapp-bridge) — server-side only: the API key never reaches the browser.
// Nothing here ever throws: WhatsApp being down must never break billing.

const TIMEOUT_MS = 8000;
export const NOT_SET_UP = "WhatsApp not set up. Go to Settings → WhatsApp.";

export type WhatsappConfig = { serverUrl: string; apiKey: string; sessionId: string };

export type WhatsappSettings = {
  config: WhatsappConfig;
  autoSend: boolean;
  autoSendStatus: boolean;
  /** true when the server address / key come from the WHATSAPP_SERVER_URL / WHATSAPP_API_KEY env vars */
  fromEnv: { serverUrl: boolean; apiKey: boolean };
};

/** "Vision Care Opticals" -> "vision-care-opticals" */
export function slugify(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "shop";
}

/** Saved settings (database first, env vars as the fallback). The key is decrypted here and only ever used server-side. */
export async function getWhatsappSettings(): Promise<WhatsappSettings> {
  const r = await prisma.shopSettings.findUnique({ where: { id: 1 } });
  const envUrl = (process.env.WHATSAPP_SERVER_URL ?? "").trim();
  const envKey = (process.env.WHATSAPP_API_KEY ?? "").trim();
  const dbUrl = r?.whatsappServerUrl ?? "";
  const dbKey = decryptSecret(r?.whatsappApiKey) ?? "";
  return {
    config: {
      serverUrl: (dbUrl || envUrl).replace(/\/+$/, ""),
      apiKey: dbKey || envKey,
      sessionId: r?.whatsappSessionId || slugify(r?.shopName ?? "shop"),
    },
    autoSend: r?.whatsappAutoSend ?? false,
    autoSendStatus: r?.whatsappAutoSendStatus ?? false,
    fromEnv: { serverUrl: !dbUrl && !!envUrl, apiKey: !dbKey && !!envKey },
  };
}

export async function getWhatsappConfig(): Promise<WhatsappConfig> {
  return (await getWhatsappSettings()).config;
}

export const isConfigured = (c: WhatsappConfig) => !!c.serverUrl && !!c.apiKey;

type Reply = { ok: boolean; status: number; data: Record<string, unknown> };

/** One call to the WhatsApp server. Throws on network problems (callers below turn that into a friendly result). */
async function call(c: WhatsappConfig, method: string, path: string, body?: unknown): Promise<Reply> {
  const parsed = parseServerUrl(c.serverUrl);
  if ("error" in parsed) throw new Error(parsed.error);
  await assertPublicHost(parsed.url);
  const res = await fetch(parsed.url + path, {
    method,
    headers: { "x-api-key": c.apiKey, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "manual", // never follow a redirect to somewhere else
    cache: "no-store",
  });
  let data: Record<string, unknown> = {};
  try {
    const j = await res.json();
    if (j && typeof j === "object") data = j as Record<string, unknown>;
  } catch {}
  return { ok: res.ok, status: res.status, data };
}

export type SendResult = { ok: true } | { ok: false; error: string };

/** Sends one WhatsApp message and says why when it didn't go. Never throws. */
export async function sendWhatsAppDetailed(phone: string, message: string): Promise<SendResult> {
  try {
    const c = await getWhatsappConfig();
    if (!isConfigured(c)) return { ok: false, error: NOT_SET_UP };
    const number = whatsappNumber(phone);
    if (!number || number.length < 10 || number.length > 15) return { ok: false, error: "The customer's phone number isn't valid" };
    const r = await call(c, "POST", "/messages/send", { sessionId: c.sessionId, phone: number, message });
    if (r.ok && r.data.success === true) return { ok: true };
    if (r.status === 401) return { ok: false, error: "The WhatsApp server rejected the API key. Check it in Settings → WhatsApp." };
    if (r.status === 404 || r.status === 503) return { ok: false, error: "WhatsApp isn't connected. Open Settings → WhatsApp and scan the QR code." };
    return { ok: false, error: typeof r.data.error === "string" ? r.data.error : "WhatsApp could not send the message" };
  } catch {
    return { ok: false, error: "Couldn't reach the WhatsApp server. Check the address in Settings → WhatsApp." };
  }
}

/** true = sent. Never throws; false when WhatsApp isn't set up or anything goes wrong. */
export async function sendWhatsAppMessage(phone: string, message: string): Promise<boolean> {
  return (await sendWhatsAppDetailed(phone, message)).ok;
}

export type WhatsappStatus = {
  connected: boolean;
  qr: string | null;
  loading: boolean;
  noSession: boolean;
  phone?: string | null;
  /** the server can't be reached (wrong address, key, or it's switched off) */
  offline?: boolean;
  /** no server address / key saved yet */
  notConfigured?: boolean;
  error?: string;
};

const BASE: WhatsappStatus = { connected: false, qr: null, loading: false, noSession: false };

export async function getWhatsappStatus(): Promise<WhatsappStatus> {
  try {
    const c = await getWhatsappConfig();
    if (!isConfigured(c)) return { ...BASE, notConfigured: true };
    const r = await call(c, "GET", `/sessions/${encodeURIComponent(c.sessionId)}/status`);
    if (r.status === 401) return { ...BASE, offline: true, error: "The WhatsApp server rejected the API key." };
    if (!r.ok) return { ...BASE, offline: true };
    const d = r.data;
    return {
      connected: d.connected === true,
      qr: typeof d.qr === "string" && d.qr.startsWith("data:image/") ? d.qr : null,
      loading: d.loading === true,
      noSession: d.noSession === true,
      phone: typeof d.phone === "string" ? d.phone : null,
    };
  } catch {
    return { ...BASE, offline: true };
  }
}

export async function startWhatsappSession(): Promise<void> {
  try {
    const c = await getWhatsappConfig();
    if (isConfigured(c)) await call(c, "POST", `/sessions/${encodeURIComponent(c.sessionId)}/start`);
  } catch {}
}

/** Logs the shop's WhatsApp out on the server. Returns false if that didn't work. */
export async function disconnectWhatsappSession(): Promise<boolean> {
  try {
    const c = await getWhatsappConfig();
    if (!isConfigured(c)) return false;
    return (await call(c, "DELETE", `/sessions/${encodeURIComponent(c.sessionId)}`)).ok;
  } catch {
    return false;
  }
}
