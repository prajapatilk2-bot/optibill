import { NextRequest } from "next/server";
import { z } from "zod";
import { handle, ok, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/db";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

const bodySchema = z.strictObject({ email: z.string().trim().max(200).nullable() });

// PUT /api/backup/recipient — Settings -> Backups (owner only): the e-mail address the nightly backup is sent to ("" or null = go back to the owner's login e-mail)
export const PUT = handle(async (req: NextRequest) => {
  const user = await requireUser("SUPER_ADMIN");
  rateLimit(req, "backup-recipient", 20, 3_600_000, user.id);
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Enter an e-mail address");
  const email = parsed.data.email?.toLowerCase() || null;
  if (email && !z.email().safeParse(email).success) throw new HttpError(400, "That does not look like a valid e-mail address");
  await prisma.shopSettings.upsert({ where: { id: 1 }, update: { backupEmail: email }, create: { id: 1, backupEmail: email } });
  return ok({ backupEmail: email });
});
