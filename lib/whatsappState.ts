import { prisma } from "@/lib/db";
import { getWhatsappStatus, type WhatsappStatus } from "@/lib/whatsappServer";
import { syncWhatsappNotifications } from "@/lib/whatsappAlerts";

// "Is WhatsApp connected right now?" in one word, for the banner, the sidebar dot and the cron job.
// The answer is kept for 60 seconds so many open pages never hammer the WhatsApp server.

export type WhatsappState = {
  connected: boolean;
  /** not_configured = no WhatsApp server on this deployment, or the shop never linked WhatsApp and does not use auto-send;
   *  error = the server could not be asked (or is still starting up): says nothing about the connection */
  status: "connected" | "disconnected" | "not_configured" | "error";
};

const TTL_MS = 60_000;
let cache: { at: number; value: WhatsappState } | null = null;
let inflight: Promise<WhatsappState> | null = null;

/** Full status (as the settings page sees it) -> one word. */
export function stateFrom(s: WhatsappStatus, autoSend: boolean): WhatsappState {
  if (s.notConfigured) return { connected: false, status: "not_configured" };
  if (s.offline) return { connected: false, status: "error" };
  if (s.connected) return { connected: true, status: "connected" };
  if (s.loading) return { connected: false, status: "error" }; // starting up: not a verdict yet
  // never linked and no automatic messages wanted: nothing is being missed, so no alarm
  if (s.noSession && !autoSend) return { connected: false, status: "not_configured" };
  return { connected: false, status: "disconnected" };
}

async function autoSendOn(): Promise<boolean> {
  try {
    return (await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { whatsappAutoSend: true } }))?.whatsappAutoSend ?? false;
  } catch {
    return false;
  }
}

/** Remember a status that was just fetched (the settings page does this, so the banner follows a reconnect at once). */
export async function rememberWhatsappStatus(s: WhatsappStatus): Promise<WhatsappState> {
  const value = stateFrom(s, s.noSession ? await autoSendOn() : false);
  cache = { at: Date.now(), value };
  await syncWhatsappNotifications(value.status);
  return value;
}

/** The state, from the 60-second cache when it is fresh (`force` skips the cache: used by the cron job). Never throws. */
export async function currentWhatsappState(force = false): Promise<WhatsappState> {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return cache.value;
  if (inflight) return inflight; // many pages asking at once share one call
  inflight = (async () => {
    try {
      return await rememberWhatsappStatus(await getWhatsappStatus());
    } catch {
      return { connected: false, status: "error" } as WhatsappState;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}
