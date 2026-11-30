import { NextRequest } from "next/server";
import { handle, ok, isDateStr, round2, HttpError } from "@/lib/http";
import { monthEndStr, monthStartStr } from "@/lib/dates";
import { requireUser } from "@/lib/session";
import { expensesBetween, salesBetween } from "@/lib/stats";

export const dynamic = "force-dynamic";

// Aggregates for the Reports page. The bill list itself comes from GET /api/bills?from=&to=
export const GET = handle(async (req: NextRequest) => {
  await requireUser("SUPER_ADMIN", "MANAGER");
  const from = req.nextUrl.searchParams.get("from") || monthStartStr();
  const to = req.nextUrl.searchParams.get("to") || monthEndStr();
  if (!isDateStr(from) || !isDateStr(to)) throw new HttpError(400, "Invalid date range");
  if (from > to) throw new HttpError(400, "'From' date must be before 'To' date");
  const [sales, expenses] = await Promise.all([salesBetween(from, to), expensesBetween(from, to)]);
  return ok({
    from,
    to,
    sales: { total: sales.total, bills: sales.count, collected: sales.collected, due: sales.due },
    paymentBreakdown: sales.byMode,
    expenses,
    net: round2(sales.total - expenses.total),
  });
});
