import { z } from "zod";
import { handle, ok } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { rateLimit } from "@/lib/rateLimit";
import { verifyMembershipOtp } from "@/lib/membershipOtp";

export const dynamic = "force-dynamic";

const schema = z.strictObject({ challengeId: z.number().int().positive(), mobile: z.string().min(7).max(25), code: z.string().max(12) });

// POST /api/memberships/otp/verify — the code the customer read out; returns the one-time token the bill carries
export const POST = handle(async (req: Request) => {
  const user = await requirePermission("create_bills");
  rateLimit(req, "membership-otp-verify", 60, 3_600_000, user.id);
  const body = schema.parse(await req.json());
  return ok(await verifyMembershipOtp(body.challengeId, body.mobile, body.code));
});
