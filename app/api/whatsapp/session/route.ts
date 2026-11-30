import { handle, ok, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { disconnectWhatsappSession } from "@/lib/whatsappServer";

export const dynamic = "force-dynamic";

// Disconnect: log this shop's WhatsApp out on the server (DELETE /sessions/<id>).
export const DELETE = handle(async () => {
  await requireUser("SUPER_ADMIN", "MANAGER");
  if (!(await disconnectWhatsappSession())) throw new HttpError(502, "Couldn't disconnect. Check that the WhatsApp server is online.");
  return ok({ disconnected: true });
});
