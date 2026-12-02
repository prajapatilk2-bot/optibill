"use client";

import useSWR from "swr";

export type WhatsappLite = { connected: boolean; status: "connected" | "disconnected" | "not_configured" | "error" };

/**
 * The WhatsApp connection, shared by the dashboard banner and the sidebar dot: one key, so SWR makes ONE request for both
 * (and re-checks every 2 minutes). Errors and 'error' / 'not_configured' answers never raise an alarm.
 */
export function useWhatsappStatus() {
  const { data, mutate } = useSWR<WhatsappLite>("/api/whatsapp/status", { refreshInterval: 2 * 60 * 1000 });
  return { status: data?.status, disconnected: data?.status === "disconnected", refresh: () => mutate() };
}
