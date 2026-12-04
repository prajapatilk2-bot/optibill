import { prisma } from "@/lib/db";
import { randomInt } from "crypto";
import { assertPublicHost, parseServerUrl } from "@/lib/whatsappUrl";
import { whatsappNumber } from "@/lib/whatsapp";

// Talks to the WhatsApp server (see /whatsapp-bridge) — server-side only: the API key never reaches the browser.
// The server address and API key are fixed infrastructure: they come from the WHATSAPP_SERVER_URL and WHATSAPP_API_KEY (or
// MASTER_API_KEY) environment variables only. Only the Session ID is per shop (saved in the database, made automatically).
// Nothing here ever throws: WhatsApp being down must never break billing.

const TIMEOUT_MS = 8000;
export const NOT_SET_UP = "WhatsApp isn't set up on this server yet. Please contact support.";

export type WhatsappConfig = { serverUrl: string; apiKey: string; sessionId: string };

export type WhatsappSettings = {
  config: WhatsappConfig;
  autoSend: boolean;
  autoSendStatus: boolean;
};

/** "Vision Care Opticals" -> "vision-care-opticals" */
export function slugify(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "shop";
}

/** The fixed server address and key (environment variables only; nothing typed in the app and nothing saved in the database). */
function envConfig(): { serverUrl: string; apiKey: string } {
  return {
    serverUrl: (process.env.WHATSAPP_SERVER_URL ?? "").trim().replace(/\/+$/, ""),
    apiKey: (process.env.WHATSAPP_API_KEY || process.env.MASTER_API_KEY || "").trim(),
  };
}

/** "<shop-name>-<8 random letters/digits>", e.g. "vision-eye-plus-jc8byq4k" */
export function newSessionId(shopName: string | null | undefined): string {
  let tail = "";
  while (tail.length < 8) tail += randomInt(36).toString(36);
  return `${slugify(shopName ?? "shop")}-${tail}`;
}

/** Does the server already hold a session with this id? ("exists" = linked / waiting for a scan, "none", or "unknown" = could not tell) */
async function probeSession(c: { serverUrl: string; apiKey: string }, id: string): Promise<"exists" | "none" | "unknown"> {
  try {
    const r = await call({ ...c, sessionId: id }, "GET", `/sessions/${encodeURIComponent(id)}/status`);
    if (r.status === 404) return "none";
    if (!r.ok) return "unknown";
    return r.data.noSession === true ? "none" : "exists";
  } catch {
    return "unknown";
  }
}

/**
 * The shop's Session ID. Saved once and then never changed by itself (only "Regenerate" changes it). The first time:
 *  - a shop that linked WhatsApp before ids were saved was using its shop-name id: that one is kept, so its connection survives;
 *  - otherwise a fresh "<shop-name>-<random>" id is made and saved;
 *  - if the server can't be reached to tell, nothing is saved yet (the shop-name id is used until the next try).
 */
export async function ensureSessionId(): Promise<string> {
  const read = () => prisma.shopSettings.findUnique({ where: { id: 1 }, select: { whatsappSessionId: true, shopName: true } });
  const row = await read();
  if (row?.whatsappSessionId) return row.whatsappSessionId;
  const legacy = slugify(row?.shopName ?? "shop");
  const env = envConfig();
  let chosen: string;
  if (!env.serverUrl || !env.apiKey) chosen = newSessionId(row?.shopName);
  else {
    const found = await probeSession(env, legacy);
    if (found === "unknown") return legacy;
    chosen = found === "exists" ? legacy : newSessionId(row?.shopName);
  }
  // only the first writer wins (two requests at once must not make two ids)
  const saved = await prisma.shopSettings.updateMany({ where: { id: 1, whatsappSessionId: null }, data: { whatsappSessionId: chosen } });
  if (saved.count === 0 && !row) await prisma.shopSettings.create({ data: { id: 1, whatsappSessionId: chosen } }).catch(() => {});
  return (await read())?.whatsappSessionId ?? chosen;
}

/** "Regenerate": a brand-new Session ID (WhatsApp must be linked again). The old session is removed from the server if it can be. */
export async function regenerateSessionId(): Promise<string> {
  const row = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { whatsappSessionId: true, shopName: true } });
  const id = newSessionId(row?.shopName);
  await prisma.shopSettings.upsert({ where: { id: 1 }, update: { whatsappSessionId: id }, create: { id: 1, whatsappSessionId: id } });
  const env = envConfig();
  if (row?.whatsappSessionId && env.serverUrl && env.apiKey) await call({ ...env, sessionId: row.whatsappSessionId }, "DELETE", `/sessions/${encodeURIComponent(row.whatsappSessionId)}`).catch(() => {});
  return id;
}

export async function getWhatsappSettings(): Promise<WhatsappSettings> {
  const r = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { whatsappAutoSend: true, whatsappAutoSendStatus: true } });
  const env = envConfig();
  return {
    config: { serverUrl: env.serverUrl, apiKey: env.apiKey, sessionId: await ensureSessionId() },
    autoSend: r?.whatsappAutoSend ?? false,
    autoSendStatus: r?.whatsappAutoSendStatus ?? false,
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

/** A read-only call to the WhatsApp server for the bank-alert poller (null when it is not set up / not reachable). */
export async function bridgeGet(path: string): Promise<Record<string, unknown> | null> {
  try {
    const c = await getWhatsappConfig();
    if (!isConfigured(c) || !c.sessionId) return null;
    const r = await call(c, "GET", path.replace("{session}", encodeURIComponent(c.sessionId)));
    return r.ok ? r.data : null;
  } catch {
    return null;
  }
}

/** connection = the message failed because WhatsApp isn't connected / reachable (as opposed to e.g. a bad customer number) */
export type SendResult = { ok: true } | { ok: false; error: string; connection?: boolean };

/** Sends one WhatsApp message and says why when it didn't go. Never throws. */
export async function sendWhatsAppDetailed(phone: string, message: string): Promise<SendResult> {
  try {
    const c = await getWhatsappConfig();
    if (!isConfigured(c)) return { ok: false, error: NOT_SET_UP, connection: true };
    const number = whatsappNumber(phone);
    if (!number || number.length < 10 || number.length > 15) return { ok: false, error: "The customer's phone number isn't valid" };
    const r = await call(c, "POST", "/messages/send", { sessionId: c.sessionId, phone: number, message });
    if (r.ok && r.data.success === true) return { ok: true };
    if (r.status === 401) return { ok: false, error: "The WhatsApp server rejected the API key. Please contact support.", connection: true };
    if (r.status === 404 || r.status === 503) return { ok: false, error: "WhatsApp isn't connected. Open Settings → WhatsApp and scan the QR code.", connection: true };
    return { ok: false, error: typeof r.data.error === "string" ? r.data.error : "WhatsApp could not send the message" };
  } catch {
    return { ok: false, error: "Couldn't reach the WhatsApp server. It may be waking up: try again in a minute.", connection: true };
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
  /** the server address / key are not set in the environment */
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
