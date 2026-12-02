import { handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { fetchAllCustomers } from "@/lib/masterCustomers";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Master Admin: every live client's customers, merged (each row has its clientName). ?refresh=1 asks the shops again (they allow one
// request a minute; a shop that says "too soon" shows its last answer).
export const GET = handle(async (req: Request) => {
  await requireUser("MASTER_ADMIN");
  return ok(await fetchAllCustomers(new URL(req.url).searchParams.get("refresh") === "1"));
});
