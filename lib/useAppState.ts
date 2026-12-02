"use client";

import useSWR from "swr";
import type { AppState } from "@/lib/appStateTypes";

/**
 * The bell, the WhatsApp banner / dot and the reminders badge all read this ONE request (/api/app-state), re-checked every
 * 2 minutes. SWR shares it between every component that calls this hook, so a page load wakes one serverless function.
 */
export function useAppState() {
  return useSWR<AppState>("/api/app-state", { refreshInterval: 2 * 60 * 1000 });
}
