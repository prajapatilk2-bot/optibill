"use client";

import { useAppState } from "@/lib/useAppState";

export type { AppState } from "@/lib/appStateTypes";

/** The WhatsApp part of the shared app state (banner and sidebar dot). 'error' / 'not_configured' / not loaded yet never raise an alarm. */
export function useWhatsappStatus() {
  const { data, mutate } = useAppState();
  const status = data?.whatsapp.status;
  return { status, disconnected: status === "disconnected", refresh: () => mutate() };
}
