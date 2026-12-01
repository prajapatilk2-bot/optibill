import { prisma } from "@/lib/db";
import { handle, ok, readJson, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { encryptSecret } from "@/lib/secretBox";
import { parseServerUrl } from "@/lib/whatsappUrl";
import { getWhatsappSettings, isConfigured, slugify } from "@/lib/whatsappServer";

export const dynamic = "force-dynamic";

const SESSION_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** What the Settings page needs. The API key itself is NEVER returned — only whether one is saved. */
async function view() {
  const s = await getWhatsappSettings();
  const shop = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { shopName: true, phone: true, whatsappSessionId: true, lowStockAlerts: true, ownerPhone: true, annualReminderEnabled: true, annualReminderDays: true } });
  return {
    serverUrl: s.config.serverUrl,
    hasApiKey: !!s.config.apiKey,
    sessionId: s.config.sessionId,
    sessionIdSaved: !!shop?.whatsappSessionId,
    suggestedSessionId: slugify(shop?.shopName ?? "shop"),
    autoSend: s.autoSend,
    autoSendStatus: s.autoSendStatus,
    configured: isConfigured(s.config),
    fromEnv: s.fromEnv,
    shopPhone: shop?.phone ?? null,
    lowStockAlerts: shop?.lowStockAlerts ?? true,
    annualReminderEnabled: shop?.annualReminderEnabled ?? true,
    annualReminderDays: shop?.annualReminderDays ?? 365,
    alertPhone: shop?.ownerPhone || shop?.phone || null, // where low-stock alerts are sent
  };
}

export const GET = handle(async () => {
  await requireUser("SUPER_ADMIN", "MANAGER");
  return ok(await view());
});

// Partial update: send only what changed. apiKey: "" / missing = keep the saved key; clearApiKey: true removes it.
export const PUT = handle(async (req: Request) => {
  await requireUser("SUPER_ADMIN", "MANAGER");
  const body = await readJson(req);
  const data: Record<string, unknown> = {};

  if ("serverUrl" in body) {
    const raw = typeof body.serverUrl === "string" ? body.serverUrl.trim() : "";
    if (raw === "") data.whatsappServerUrl = null;
    else {
      const p = parseServerUrl(raw);
      if ("error" in p) throw new HttpError(400, p.error);
      data.whatsappServerUrl = p.url;
    }
  }
  if (body.clearApiKey === true) data.whatsappApiKey = null;
  else if (typeof body.apiKey === "string" && body.apiKey.trim() !== "") {
    const key = body.apiKey.trim();
    if (key.length > 200) throw new HttpError(400, "That API key is too long");
    data.whatsappApiKey = encryptSecret(key);
  }
  if ("sessionId" in body) {
    const id = typeof body.sessionId === "string" ? body.sessionId.trim() : "";
    if (id !== "" && !SESSION_ID.test(id)) throw new HttpError(400, "Session ID can only have letters, numbers, - and _ (up to 64)");
    data.whatsappSessionId = id || null;
  }
  if ("autoSend" in body) data.whatsappAutoSend = body.autoSend === true;
  if ("autoSendStatus" in body) data.whatsappAutoSendStatus = body.autoSendStatus === true;

  if (Object.keys(data).length > 0) {
    await prisma.shopSettings.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
  }
  return ok(await view());
});
