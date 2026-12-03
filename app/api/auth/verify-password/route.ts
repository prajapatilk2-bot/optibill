import { handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { rateLimit } from "@/lib/rateLimit";
import { checkOwnPassword } from "@/lib/passwordGuard";
import { readBody, verifyPasswordSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

// Is this the logged-in user's own password? Any role. Replies { valid } and nothing else about the user.
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  rateLimit(req, "verify-password", 10, 15 * 60_000, user.id);
  const body = await readBody(req, verifyPasswordSchema);
  return ok({ valid: await checkOwnPassword(user.id, body.password) });
});
