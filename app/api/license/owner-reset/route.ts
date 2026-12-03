import { timingSafeEqual } from "crypto";
import { prisma } from "@/lib/db";
import { handle, ok, HttpError } from "@/lib/http";
import { sendResetEmail } from "@/lib/passwordReset";
import { appBaseUrl } from "@/lib/whatsappNotify";
import { readBody, ownerResetSchema } from "@/lib/schemas";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

// PUBLIC, called by the vendor's panel (Admin → Clients → Reset Password) on a CLIENT deployment. The licence key is the
// credential: it must equal this deployment's LICENSE_KEY. It emails this shop's owner a reset link. It returns nothing
// secret, and cannot be used to set a password: at worst it sends the owner one (rate-limited) email.
export const POST = handle(async (req: Request) => {
  rateLimit(req, "owner-reset", 5, 60_000); // a few tries a minute per caller
  const body = await readBody(req, ownerResetSchema);
  const expected = (process.env.LICENSE_KEY ?? "").trim();
  const given = typeof body.licenseKey === "string" ? body.licenseKey.trim() : "";
  const a = Buffer.from(expected), b = Buffer.from(given);
  if (!expected || a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpError(403, "Not allowed");

  // the shop owner: the first active Super Admin that has an email address
  const owner = await prisma.user.findFirst({ where: { role: "SUPER_ADMIN", isActive: true, email: { not: null } }, orderBy: { id: "asc" } });
  if (!owner?.email) throw new HttpError(404, "This shop has no owner with an email address");
  const r = await sendResetEmail({ id: owner.id, name: owner.name, email: owner.email }, appBaseUrl(req));
  if (r.status === "cooldown") throw new HttpError(429, "A reset email was just sent. Please wait a minute.");
  if (r.status === "failed") throw new HttpError(502, `The email could not be sent: ${r.error}`);
  return ok({ sent: true, to: owner.email, emailConfigured: r.via !== "log" });
});
