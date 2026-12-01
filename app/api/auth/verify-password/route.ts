import { handle, ok, readJson } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { checkOwnPassword } from "@/lib/passwordGuard";

export const dynamic = "force-dynamic";

// Is this the logged-in user's own password? Any role. Replies { valid } and nothing else about the user.
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const body = await readJson(req);
  return ok({ valid: await checkOwnPassword(user.id, body.password) });
});
