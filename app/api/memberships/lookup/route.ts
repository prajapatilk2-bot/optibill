import { NextRequest } from "next/server";
import { handle, ok } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { usableMemberships } from "@/lib/billMembership";
import { parseBenefits } from "@/lib/benefits";

export const dynamic = "force-dynamic";

// GET /api/memberships/lookup?mobile=… — the memberships this number can use today (billing staff, when a customer's mobile is entered)
export const GET = handle(async (req: NextRequest) => {
  await requirePermission("create_bills");
  const mobile = req.nextUrl.searchParams.get("mobile") ?? "";
  const rows = await usableMemberships(mobile);
  return ok(
    rows.map((m) => ({
      id: m.id, planName: m.planName, customerName: m.customerName, startsAt: m.startsAt, endsAt: m.endsAt,
      maxUses: m.maxUses, usesCount: m.usesCount, usesLeft: m.usesLeft, benefits: parseBenefits(m.benefits),
    }))
  );
});
