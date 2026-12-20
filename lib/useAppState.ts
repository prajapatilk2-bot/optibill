"use client";

import { useEffect } from "react";
import useSWR, { useSWRConfig } from "swr";
import type { AppState } from "@/lib/appStateTypes";

// The bell, the WhatsApp banner / dot and the reminders badge all read this ONE request (/api/app-state). SWR shares it between every
// component that calls this hook, so a page load wakes one serverless function.
//
// Every request keeps the database (Neon) awake for 5 more minutes and the free plan only has a fixed number of compute hours a month,
// so this does NOT poll all day: it checks every 5 minutes while the person is actually using the app, stops after 15 minutes without
// a click / key / touch / scroll, and refreshes at once when they come back. (SWR already pauses while the tab is hidden.)
const POLL_MS = 5 * 60_000;
const IDLE_MS = 15 * 60_000;
let lastActive = Date.now();

export function useAppState() {
  const { mutate } = useSWRConfig();
  useEffect(() => {
    const onActivity = () => {
      const wasIdle = Date.now() - lastActive > IDLE_MS;
      lastActive = Date.now(); // before mutate: a paused hook refuses to fetch
      if (wasIdle) void mutate("/api/app-state");
    };
    const events = ["pointerdown", "keydown", "touchstart", "scroll"] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true, capture: true }));
    return () => events.forEach((e) => window.removeEventListener(e, onActivity, { capture: true }));
  }, [mutate]);
  return useSWR<AppState>("/api/app-state", { refreshInterval: POLL_MS, isPaused: () => Date.now() - lastActive > IDLE_MS });
}
