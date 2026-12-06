import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { hasAnyPermission, settingsAccess, canManageWhatsApp, type PermissionKey } from "@/lib/permissions";

/** For page layouts: back to the dashboard unless the (database-checked) user has at least one of the permissions. */
export async function guardPage(...keys: PermissionKey[]) {
  const user = await getSessionUser();
  if (!user || !hasAnyPermission(user, ...keys)) redirect("/dashboard");
}

/** Settings: Change Settings, the Manager's limited part, or one of the settings tabs with their own permission (Users, Export Data, WhatsApp). */
export async function guardSettings() {
  const user = await getSessionUser();
  if (!user || (settingsAccess(user) === "none" && !hasAnyPermission(user, "manage_users", "export_data", "manage_whatsapp"))) redirect("/dashboard");
}
