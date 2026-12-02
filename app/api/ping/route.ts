import { NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

// Public and tiny. The app calls it as soon as a page opens, so the serverless function and the database (a sleeping
// Neon compute takes a few seconds to wake) are already warm when the user clicks something.
// 1. It touches the database (at most once every 20 s per server instance, so it can't be used to hammer it).
// 2. When the caller is logged in, it also calls the busiest API routes with the caller's own cookie. Every route is its own
//    serverless function, so this wakes several of them at once, in the background, after the reply has been sent.
let lastDb = 0;
let lastWarm = 0;
// Every page also asks for the notification bell, the WhatsApp state (banner / sidebar dot) and the reminders count, so those
// functions are woken too, not only the list routes.
const WARM_ROUTES = ["/api/dashboard", "/api/customers?limit=1", "/api/bills?limit=1", "/api/admin/clients", "/api/notifications", "/api/whatsapp/status", "/api/reminders/count"];

export async function GET(req: Request) {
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

  let warming = 0;
  const cookie = req.headers.get("cookie");
  if (cookie && now - lastWarm > 60_000) {
    lastWarm = now;
    const origin = new URL(req.url).origin;
    warming = WARM_ROUTES.length;
    waitUntil(
      Promise.allSettled(
        WARM_ROUTES.map(async (path) => {
          const t0 = Date.now();
          try {
            const r = await fetch(origin + path, { headers: { cookie }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
            await r.arrayBuffer();
            console.log(`[ping] warmed ${path.split("?")[0]} -> ${r.status} in ${Date.now() - t0} ms`);
          } catch (e) {
            console.log(`[ping] warm ${path.split("?")[0]} failed: ${e instanceof Error ? e.message : e}`);
          }
        })
      )
    );
  }
  return NextResponse.json({ ok: true, ts: now, db, warming }, { headers: { "Cache-Control": "no-store" } });
}
