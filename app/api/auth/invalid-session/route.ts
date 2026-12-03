import { NextResponse } from "next/server";
import { tokenProblem } from "@/lib/auth";
import { clientIp } from "@/lib/rateLimit";
import { logSecurity } from "@/lib/securityLog";

export const dynamic = "force-dynamic";

// The middleware sends an API request here (instead of answering it) when it carries a login cookie that is not valid. A cookie that was
// signed by someone else (a forged or tampered one) is written to the security log; a merely expired one is not. Always answers 401.
async function handler(req: Request) {
  const token = /(?:^|;\s*)optibill_token=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1];
  if (token && (await tokenProblem(decodeURIComponent(token))) === "tampered") {
    logSecurity("SUSPICIOUS_REQUEST", { ip: clientIp(req), details: "a login cookie that this app did not sign was presented", onceKey: clientIp(req) });
  }
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}
export { handler as GET, handler as POST, handler as PUT, handler as PATCH, handler as DELETE };
