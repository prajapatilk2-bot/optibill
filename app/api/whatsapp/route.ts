import { prisma } from "@/lib/db";
import { handle, ok, HttpError } from "@/lib/http";
import { requireSettingsAccess, type SessionUser } from "@/lib/session";
import { isSuperAdmin } from "@/lib/roles";
import { getWhatsappSettings, isConfigured, regenerateSessionId } from "@/lib/whatsappServer";
import { readBody, whatsappSettingsSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

/**
 * What the Settings page needs. The server address and API key are environment variables: the key is never sent, and the
 * address only as a bare domain, only to the shop owner (together with the Session ID). Managers get neither.
 */
async function view(user: SessionUser) {
  const s = await getWhatsappSettings();
  const shop = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { phone: true, lowStockAlerts: true, ownerPhone: true, annualReminderEnabled: true, annualReminderDays: true } });
  let serverHost: string | null = null;
  try {
    serverHost = s.config.serverUrl ? new URL(s.config.serverUrl).host : null;
  } catch {
    serverHost = null;
  }
  const owner = isSuperAdmin(user.role);
  return {
    canManageServer: owner,
    ...(owner ? { serverHost, sessionId: s.config.sessionId } : {}),
    autoSend: s.autoSend,
    autoSendStatus: s.autoSendStatus,
    configured: isConfigured(s.config),
    shopPhone: shop?.phone ?? null,
    lowStockAlerts: shop?.lowStockAlerts ?? true,
    annualReminderEnabled: shop?.annualReminderEnabled ?? true,
    annualReminderDays: shop?.annualReminderDays ?? 365,
    alertPhone: shop?.ownerPhone || shop?.phone || null, // where low-stock alerts are sent
  };
}

export const GET = handle(async () => {
  const user = await requireSettingsAccess();
  return ok(await view(user));
});

// Partial update: send only what changed. { autoSend, autoSendStatus } or { regenerateSessionId: true } (shop owner only).
// The server address, API key and Session ID can no longer be typed in: they are environment variables / generated.
export const PUT = handle(async (req: Request) => {
  const user = await requireSettingsAccess();
  const body = await readBody(req, whatsappSettingsSchema);
  const data: Record<string, unknown> = {};

  if (body.regenerateSessionId === true) {
    if (!isSuperAdmin(user.role)) throw new HttpError(403, "Only the shop owner can regenerate the WhatsApp Session ID");
    await regenerateSessionId();
  }
  if ("autoSend" in body) data.whatsappAutoSend = body.autoSend === true;
  if ("autoSendStatus" in body) data.whatsappAutoSendStatus = body.autoSendStatus === true;

  if (Object.keys(data).length > 0) {
    await prisma.shopSettings.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
  }
  return ok(await view(user));
});
