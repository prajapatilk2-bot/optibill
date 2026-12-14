"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useAppState } from "@/lib/useAppState";

/** "just now", "5 min ago", "3 h ago", "2 days ago" */
export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

const ICON: Record<string, string> = { WHATSAPP_DISCONNECTED: "🔴", WHATSAPP_RECONNECTED: "🟢", BILL_WHATSAPP_FAILED: "⚠️", BACKUP_FAILED: "💾", DELIVERY_REQUEST: "🛵", PAYMENT_CLAIM: "💰", PAYMENT_LINK_OPENED: "👁", PAYMENT_AUTO_DETECTED: "✅", PAYMENT_AMBIGUOUS: "⚠️", PAYMENT_APP_RETURNED: "👀", PAYMENT_CUSTOMER_CONFIRMED: "🧾", PAYMENT_AND_DELIVERY: "💰", DELIVERY_REQUESTED: "🛵", BALANCE_PAYMENT: "💳" };

/** The bell in the top bar: unread count, and the last 10 notifications in a dropdown (opening it marks them all read). */
export default function NotificationBell() {
  const { data: state, mutate } = useAppState(); // the shared app state (bell + WhatsApp + reminders in one request)
  const data = state?.notifications;
  const [open, setOpen] = useState(false);
  const [newIds, setNewIds] = useState<string[]>([]); // what was unread when the dropdown opened (kept highlighted while it is open)
  const box = useRef<HTMLDivElement>(null);
  const unread = data?.unreadCount ?? 0;

  // close on outside click / Escape
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  async function toggle() {
    if (open) return setOpen(false);
    setOpen(true);
    const current = await mutate(); // the freshest state when it opens
    const latest = current ?? state;
    const items = latest?.notifications.items ?? [];
    setNewIds(items.filter((i) => !i.read).map((i) => i.id));
    if (latest && latest.notifications.unreadCount > 0) {
      // mark everything read: the badge goes at once, the server catches up behind it
      mutate({ ...latest, notifications: { items: items.map((i) => ({ ...i, read: true })), unreadCount: 0 } }, { revalidate: false });
      api("/api/notifications/read-all", { method: "POST" }).catch(() => mutate());
    }
  }

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={toggle} className="btn-icon relative" aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"} aria-expanded={open} aria-haspopup="true">
        <span className="text-xl" aria-hidden="true">🔔</span>
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold leading-none text-white" aria-hidden="true">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl" role="menu">
          <p className="border-b border-gray-100 px-4 py-2.5 text-sm font-semibold text-gray-900">Notifications</p>
          {!data ? (
            <p className="px-4 py-6 text-center text-sm text-gray-500">Loading…</p>
          ) : data.items.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-gray-500">No notifications yet</p>
          ) : (
            <ul className="max-h-96 divide-y divide-gray-100 overflow-y-auto">
              {data.items.map((n) => (
                <li key={n.id} className={`flex gap-3 px-4 py-3 ${newIds.includes(n.id) ? "bg-indigo-50" : ""}`}>
                  <span className="mt-0.5 text-sm" aria-hidden="true">{ICON[n.type] ?? "🔔"}</span>
                  <div className="min-w-0">
                    <p className="text-sm text-gray-800">{n.message}</p>
                    <p className="mt-0.5 text-xs text-gray-500">{timeAgo(n.createdAt)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
