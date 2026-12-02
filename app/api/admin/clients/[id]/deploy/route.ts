import { waitUntil } from "@vercel/functions";
import { prisma } from "@/lib/db";
import { handle, ok, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { appBaseUrl } from "@/lib/whatsappNotify";
import { IN_PROGRESS, claimDeployment, ownerTempPassword, startDeployment, teardownDeployment } from "@/lib/deployPipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // creating the database + project + first build takes seconds; the build itself is watched by the status poll

// Start deploying a client: its own Prisma Postgres database + Vercel project. Replies at once (202); the page then polls
// GET .../deploy/status. The first login's password is generated here and returned ONCE (it is not stored anywhere).
export const POST = handle(async (req: Request, { params }: { params: { id: string } }) => {
  await requireUser("MASTER_ADMIN");
  const client = await prisma.client.findUnique({ where: { id: params.id }, select: { id: true, deploymentStatus: true } });
  if (!client) throw new HttpError(404, "Client not found");
  if (client.deploymentStatus === "LIVE") throw new HttpError(400, "Already deployed");
  if ((IN_PROGRESS as readonly string[]).includes(client.deploymentStatus)) throw new HttpError(409, "A deployment is already running");
  if (!process.env.PRISMA_SERVICE_TOKEN || !process.env.VERCEL_API_TOKEN || !process.env.GITHUB_REPO_OWNER || !process.env.GITHUB_REPO_NAME) {
    throw new HttpError(500, "Deployment is not set up: PRISMA_SERVICE_TOKEN, VERCEL_API_TOKEN, GITHUB_REPO_OWNER and GITHUB_REPO_NAME must be set");
  }
  if (!(await claimDeployment(client.id))) throw new HttpError(409, "A deployment is already running");

  const adminPassword = ownerTempPassword(client.id); // temporary: the owner must replace it at the first login (also in the welcome email)
  // waitUntil keeps the serverless function alive after the reply, so the work is not cut off
  waitUntil(startDeployment(client.id, appBaseUrl(req), adminPassword));
  // Clients get the shared WhatsApp server settings copied from this deployment; say so if there is nothing to copy
  const warnings: string[] = [];
  if (!process.env.WHATSAPP_SERVER_URL?.trim() || !(process.env.WHATSAPP_API_KEY || process.env.MASTER_API_KEY)?.trim()) {
    warnings.push("WhatsApp server not configured here (WHATSAPP_SERVER_URL / WHATSAPP_API_KEY): this client will start without WhatsApp.");
  }
  return ok({ message: "Deployment started", adminLogin: { username: "admin", password: adminPassword }, warnings }, 202);
});

// Teardown: deletes the client's Vercel project and database (all their data) and returns the client to NOT_DEPLOYED.
export const DELETE = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requireUser("MASTER_ADMIN");
  const client = await prisma.client.findUnique({ where: { id: params.id }, select: { id: true, deploymentStatus: true } });
  if (!client) throw new HttpError(404, "Client not found");
  if (client.deploymentStatus === "CREATING_DB" || client.deploymentStatus === "CREATING_PROJECT") throw new HttpError(409, "Wait for the deployment step to finish first");
  const problems = await teardownDeployment(client.id);
  if (problems.length > 0) throw new HttpError(502, `Some resources could not be deleted (try again): ${problems.join("; ")}`);
  return ok({ message: "Teardown complete" });
});
