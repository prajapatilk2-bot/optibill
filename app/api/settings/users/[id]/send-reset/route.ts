import { prisma } from "@/lib/db";
import { handle, ok, parseId, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { sendResetEmail } from "@/lib/passwordReset";
import { appBaseUrl } from "@/lib/whatsappNotify";

export const dynamic = "force-dynamic";

// Super Admin: email a password-reset link to one of their users. The user chooses their own new password; the owner never
// sees it. (A user without an email address can't be emailed: set a temporary password for them in Edit instead.)
export const POST = handle(async (req: Request, { params }: { params: { id: string } }) => {
  const me = await requirePermission("manage_users");
  const id = parseId(params.id);
  if (id === me.id) throw new HttpError(400, "Use My Account to change your own password");
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target || (target.role === "MASTER_ADMIN" && me.role !== "MASTER_ADMIN")) throw new HttpError(404, "User not found");
  if (target.role === "MASTER_ADMIN") throw new HttpError(400, "The Master Admin login can't be reset here");
  if (me.role !== "MASTER_ADMIN" && target.role === "SUPER_ADMIN") throw new HttpError(403, "Super Admin accounts can't be reset here");
  if (!target.isActive) throw new HttpError(400, "This user is disabled");
  if (!target.email) throw new HttpError(400, `${target.name} has no email address. Edit the user to set a new password instead.`);

  const r = await sendResetEmail({ id: target.id, name: target.name, email: target.email }, appBaseUrl(req));
  if (r.status === "cooldown") throw new HttpError(429, "A reset email was just sent. Please wait a minute before sending another.");
  if (r.status === "failed") throw new HttpError(r.error === "Email not configured" ? 503 : 502, r.error === "Email not configured" ? "Email service not configured for this shop. Please contact support." : `The email could not be sent: ${r.error}`);
  return ok({ sent: true, to: target.email, emailConfigured: r.via !== "log" });
});
