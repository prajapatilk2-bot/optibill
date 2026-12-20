import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// PUBLIC and DELIBERATELY WITHOUT ANY DATABASE ACCESS: for uptime monitors. A monitor that asked the database something every few
// minutes would keep the Neon compute awake around the clock and use up the monthly compute allowance by itself.
export function GET() {
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
