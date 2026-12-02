import { prisma } from "@/lib/db";
import { handle, ok, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { logClient } from "@/lib/clients";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Master Admin: email the shop owner of a deployed client a password-reset link. The client's users live in the client's own
// database, so this asks that deployment to do it (POST <its address>/api/license/owner-reset, authorised by its licence key).
export const POST = handle(async (_req: Request, { params }: { params: { id: string } }) => {
  await requireUser("MASTER_ADMIN");
  const client = await prisma.client.findUnique({ where: { id: params.id }, select: { id: true, shopName: true, licenseKey: true, deploymentUrl: true, deploymentStatus: true, ownerEmail: true } });
  if (!client) throw new HttpError(404, "Client not found");
  if (!client.deploymentUrl) throw new HttpError(400, "This client has no live address yet. Deploy it first.");

  let res: Response;
  try {
    res = await fetch(`${client.deploymentUrl.replace(/\/+$/, "")}/api/license/owner-reset`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ licenseKey: client.licenseKey }),
      signal: AbortSignal.timeout(20_000),
      redirect: "manual",
      cache: "no-store",
    });
  } catch {
    throw new HttpError(502, `Could not reach ${client.shopName}'s app. Is it running?`);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; to?: string; emailConfigured?: boolean };
  if (!res.ok) throw new HttpError(res.status === 429 ? 429 : 502, data.error || `The client app answered ${res.status}`);
  await logClient(client.id, "UPDATED", `Password reset email sent to the shop owner (${data.to ?? client.ownerEmail})`).catch(() => {});
  return ok({ sent: true, to: data.to ?? client.ownerEmail, emailConfigured: data.emailConfigured !== false });
});
