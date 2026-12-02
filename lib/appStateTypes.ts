// The one answer behind the notification bell, the WhatsApp banner / sidebar dot and the reminders badge (GET /api/app-state).
export interface NotificationItem {
  id: string;
  type: string;
  message: string;
  read: boolean;
  createdAt: string;
}
export interface AppState {
  notifications: { unreadCount: number; items: NotificationItem[] };
  whatsapp: { connected: boolean; status: "connected" | "disconnected" | "not_configured" | "error" };
  reminders: { count: number };
}
