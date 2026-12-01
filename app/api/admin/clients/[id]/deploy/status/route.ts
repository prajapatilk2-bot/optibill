import { handle, ok, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { syncDeployment } from "@/lib/deployPipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// What the clients page polls while a deployment runs. Each call also checks the Vercel build, so a build that
// finishes (or fails) is noticed without any background job.
export const GET = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requireUser("MASTER_ADMIN");
  const state = await syncDeployment(params.id);
  if (!state) throw new HttpError(404, "Client not found");
  return ok(state);
});
