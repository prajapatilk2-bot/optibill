import { PrismaClient } from "@prisma/client";
import { withAccelerate } from "@prisma/extension-accelerate";
import { tunedDatabaseUrl } from "@/lib/dbUrl";

// One Prisma client per server instance.
// The vendor's own app (Neon) uses a normal postgresql:// URL, which is switched to Neon's pooled endpoint if it isn't already
// (see lib/dbUrl.ts). A client deployment on Prisma Postgres uses a prisma+postgres:// URL, which needs the Accelerate
// extension. (Migrations and the seed use DIRECT_URL instead.)
function create(): PrismaClient {
  const tuned = tunedDatabaseUrl(process.env.DATABASE_URL);
  if (tuned && tuned.changes.length > 0) console.log(`[db] DATABASE_URL adjusted for serverless: ${tuned.changes.join(", ")}`);
  const client = new PrismaClient(tuned && tuned.changes.length > 0 ? { datasourceUrl: tuned.url } : undefined);
  if (process.env.DATABASE_URL?.startsWith("prisma+postgres://")) {
    // The extension changes the client's TypeScript type; the rest of the app keeps using the plain PrismaClient type.
    return client.$extends(withAccelerate()) as unknown as PrismaClient;
  }
  return client;
}

const g = globalThis as unknown as { prisma?: PrismaClient };
export const prisma = g.prisma ?? create();
if (process.env.NODE_ENV !== "production") g.prisma = prisma;
