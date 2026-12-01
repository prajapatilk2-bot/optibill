import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

// Public and tiny. The app calls it as soon as a page opens, so the serverless function and the database (a sleeping
// Neon compute takes a few seconds to wake) are already warm when the user clicks something.
// It touches the database at most once every 20 s per server instance, so it can't be used to hammer it.
let lastDb = 0;

export async function GET() {
  const now = Date.now();
  let db: "warm" | "skipped" | "error" = "skipped";
  if (now - lastDb > 20_000) {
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
