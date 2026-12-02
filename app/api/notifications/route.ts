import { handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { listNotifications } from "@/lib/notificationsList";

export const dynamic = "force-dynamic";

/** The last 10 notifications and how many are unread. Everybody in the shop sees the same list. (The app itself reads this through /api/app-state.) */
export const GET = handle(async () => {
  await requireUser();
  return ok(await listNotifications());
});
