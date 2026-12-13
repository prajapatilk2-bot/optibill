import { z } from "zod";
import { handle, ok, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { rateLimit } from "@/lib/rateLimit";
import { sendMembershipOtp } from "@/lib/membershipOtp";
import { usableMemberships } from "@/lib/billMembership";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const schema = z.strictObject({ mobile: z.string().min(7).max(25), membershipId: z.number().int().positive().optional(), planId: z.number().int().positive().optional() });

// POST /api/memberships/otp/send — WhatsApp a 6-digit code to the customer (to use a membership they hold, or one being sold now)
export const POST = handle(async (req: Request) => {
  const user = await requirePermission("create_bills");
  rateLimit(req, "membership-otp-send", 20, 3_600_000, user.id);
  const body = schema.parse(await req.json());
  if ((body.membershipId == null) === (body.planId == null)) throw new HttpError(400, "Choose a membership or a plan");
  let sendTo = body.mobile; // a membership being SOLD goes to the number typed on the bill
  if (body.membershipId != null) {
    const m = (await usableMemberships(body.mobile)).find((x) => x.id === body.membershipId);
    if (!m) throw new HttpError(400, "That membership is not valid for this number");
    sendTo = m.mobile; // an existing membership: the code goes to the number it was sold to, never to whatever was typed now
  } else if (!(await prisma.membershipPlan.findFirst({ where: { id: body.planId, isActive: true }, select: { id: true } }))) {
    throw new HttpError(400, "That membership plan is not available");
  }
  const r = await sendMembershipOtp(sendTo, { membershipId: body.membershipId, planId: body.planId });
  return ok(r);
});
