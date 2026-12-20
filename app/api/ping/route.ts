import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

// Public and tiny. The app calls it as soon as a page opens, so the serverless function and the database (a sleeping
// Neon compute takes a few seconds to wake) are already warm when the user clicks something.
// It touches the database at most once a minute per server instance, so it can't be used to hammer it.
// (It used to also call the dashboard, customers, bills and app-state routes in the background on every page open: five more
// database-heavy requests per page open for no benefit but a slightly faster first click. That is what kept Neon busy.)
let lastDb = 0;

export async function GET() {
  const now = Date.now();
  let db: "warm" | "skipped" | "error" = "skipped";
  if (now - lastDb > 60_000) {
    lastDb = now;
    try {
      await prisma.$queryRaw`SELECT 1`;
      db = "warm";
    } catch {
      db = "error";
    }
  }

  return NextResponse.json({ ok: true, ts: now, db }, { headers: { "Cache-Control": "no-store" } });
}
