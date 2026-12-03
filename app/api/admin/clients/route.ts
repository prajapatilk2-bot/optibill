import { prisma } from "@/lib/db";
import { handle, ok } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { clientView, logClient, newLicenseKey, parseNewClient } from "@/lib/clients";
import { readBody, clientCreateSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  await requireUser("MASTER_ADMIN");
  const clients = await prisma.client.findMany({ orderBy: { createdAt: "desc" } });
  return ok(clients.map((c) => clientView(c)));
});

// Create a client: saves it with a new licence key (a UUID). The key + the client's deployment address go into that
// deployment's environment (LICENSE_KEY, LICENSE_SERVER_URL).
export const POST = handle(async (req: Request) => {
  await requireUser("MASTER_ADMIN");
  const data = parseNewClient(await readBody(req, clientCreateSchema));
  const client = await prisma.$transaction(async (tx) => {
    const c = await tx.client.create({ data: { ...data, licenseKey: newLicenseKey() } });
    await logClient(c.id, "CREATED", "Client created", tx);
    return c;
  });
  return ok(clientView(client), 201);
});
