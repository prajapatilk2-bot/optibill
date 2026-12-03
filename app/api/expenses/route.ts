import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { handle, ok, requiredStr, str, isDateStr, round2, HttpError } from "@/lib/http";
import { requirePermission } from "@/lib/session";
import { toDateStr, monthStartStr, monthEndStr } from "@/lib/dates";
import { readBody, expenseSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: NextRequest) => {
  await requirePermission("manage_expenses");
  const sp = req.nextUrl.searchParams;
  const from = sp.get("from") || monthStartStr();
  const to = sp.get("to") || monthEndStr();
  if (!isDateStr(from) || !isDateStr(to)) throw new HttpError(400, "Invalid date range");
  const expenses = await prisma.expense.findMany({
    where: { date: { gte: from, lte: to } },
    orderBy: [{ date: "desc" }, { id: "desc" }],
  });
  const total = round2(expenses.reduce((s, e) => s + e.amount, 0));
  return ok({ expenses, total, from, to });
});

export const POST = handle(async (req: Request) => {
  await requirePermission("manage_expenses");
  const body = await readBody(req, expenseSchema);
  const name = requiredStr(body.name, "Expense name");
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, "Enter a valid amount");
  const date = str(body.date) ?? toDateStr();
  if (!isDateStr(date)) throw new HttpError(400, "Invalid date");
  const expense = await prisma.expense.create({ data: { name, amount: round2(amount), date, note: str(body.note) } });
  return ok(expense, 201);
});
