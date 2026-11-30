import { handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { getWhatsappStatus } from "@/lib/whatsappServer";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  await requireUser("SUPER_ADMIN", "MANAGER");
  return ok(await getWhatsappStatus());
});
